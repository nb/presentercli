/**
 * Tests for undo navigation functionality
 *
 * Previously there was a bug where undo stopped working after 2-3 uses.
 * Root cause: getHistory() returned a reference, and logNavigationHistory()
 * mutated it with shift(), removing 2 elements per undo instead of 1.
 *
 * Fix applied:
 * 1. getHistory() now returns a copy: [...this.history]
 * 2. logNavigationHistory() now uses slice(1) instead of shift()
 */

import { SlideNavigator } from '../slide-navigator';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

describe('Undo Navigation', () => {
  let tempDir: string;
  let slidesDir: string;
  let navigator: SlideNavigator;

  beforeEach(() => {
    // Create temp directory with test slides
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'undo-test-'));
    slidesDir = path.join(tempDir, 'slides');
    fs.mkdirSync(slidesDir);

    // Create 10 slides
    for (let i = 1; i <= 10; i++) {
      const slideNum = i.toString().padStart(2, '0');
      fs.writeFileSync(
        path.join(slidesDir, `${slideNum}-slide.md`),
        `# Slide ${i}\n\nContent for slide ${i}.`
      );
    }

    navigator = new SlideNavigator(slidesDir);
  });

  afterEach(() => {
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  /**
   * Test that undo works correctly multiple times in a row
   */
  test('undo should work multiple times in a row', async () => {
    await navigator.loadSlides();

    // Navigate forward 5 times: 0 -> 1 -> 2 -> 3 -> 4 -> 5
    for (let i = 0; i < 5; i++) {
      navigator.nextSlide();
    }

    expect(navigator.getCurrentIndex()).toBe(5);
    expect(navigator.getHistory()).toEqual([0, 1, 2, 3, 4, 5]);

    // Undo 5 times: should go 5 -> 4 -> 3 -> 2 -> 1 -> 0
    const undoResults: { index: number; success: boolean }[] = [];

    for (let i = 0; i < 5; i++) {
      const success = navigator.undoNavigation();
      undoResults.push({
        index: navigator.getCurrentIndex(),
        success,
      });
    }

    // All 5 undos should succeed
    expect(undoResults).toEqual([
      { index: 4, success: true },
      { index: 3, success: true },
      { index: 2, success: true },
      { index: 1, success: true },
      { index: 0, success: true },
    ]);

    // Should be back at slide 0
    expect(navigator.getCurrentIndex()).toBe(0);

    // 6th undo should fail (can't go before start)
    const sixthUndo = navigator.undoNavigation();
    expect(sixthUndo).toBe(false);
  });

  /**
   * Test that getHistory() returns a copy, not a reference (the fix)
   */
  test('getHistory() returns a copy, preventing external mutation', async () => {
    await navigator.loadSlides();
    navigator.nextSlide();
    navigator.nextSlide();

    const history1 = navigator.getHistory();
    const history2 = navigator.getHistory();

    // Should be equal in content but different references
    expect(history1).toEqual(history2);
    expect(history1).not.toBe(history2); // Different references!

    // Mutating one should NOT affect the other or internal state
    history1.push(999);
    expect(history2).not.toContain(999);
    expect(navigator.getHistory()).not.toContain(999);

    console.log('FIX VERIFIED: getHistory() returns a copy, not a reference');
  });

  /**
   * Test that simulated mutation no longer breaks undo (the fix works)
   */
  test('undo works even when caller mutates returned history', async () => {
    await navigator.loadSlides();

    // Navigate forward 5 times
    for (let i = 0; i < 5; i++) {
      navigator.nextSlide();
    }

    expect(navigator.getCurrentIndex()).toBe(5);

    // Simulate what the old buggy logNavigationHistory() did
    const simulateMutatingLogger = (): void => {
      const history = navigator.getHistory();
      if (history.length > 0) {
        history.shift(); // This used to mutate internal state!
      }
    };

    const undoResults: { index: number; success: boolean }[] = [];

    // Try to undo 5 times, calling the "mutating" logger before each
    for (let i = 0; i < 5; i++) {
      simulateMutatingLogger(); // No longer affects internal state
      const success = navigator.undoNavigation();
      undoResults.push({
        index: navigator.getCurrentIndex(),
        success,
      });
    }

    // All 5 undos should succeed (fix is working!)
    const successfulUndos = undoResults.filter(r => r.success);
    expect(successfulUndos.length).toBe(5);
    expect(navigator.getCurrentIndex()).toBe(0);

    console.log('FIX VERIFIED: Undo works correctly even with external mutation attempts');
  });

  /**
   * Stress test: many navigations and undos
   */
  test('stress test: 10 forward navigations, 10 undos', async () => {
    await navigator.loadSlides();

    // Navigate forward 10 times (will go beyond bounds due to separate bug)
    for (let i = 0; i < 10; i++) {
      navigator.nextSlide();
    }

    const startIndex = navigator.getCurrentIndex();
    const initialHistoryLength = navigator.getHistory().length;

    // Undo all the way back
    let undoCount = 0;
    while (navigator.undoNavigation()) {
      undoCount++;
      if (undoCount > 20) break; // Safety limit
    }

    expect(navigator.getCurrentIndex()).toBe(0);
    // Should be able to undo (initialHistoryLength - 1) times
    expect(undoCount).toBe(initialHistoryLength - 1);

    console.log(`Stress test passed: ${undoCount} successful undos from position ${startIndex}`);
  });

  /**
   * Test undo after mixed navigation (forward, back, jump)
   */
  test('undo works correctly after mixed navigation', async () => {
    await navigator.loadSlides();

    // Complex navigation pattern
    navigator.nextSlide();     // 0 -> 1
    navigator.nextSlide();     // 1 -> 2
    navigator.prevSlide();     // 2 -> 1
    navigator.jumpToSlide(5);  // 1 -> 5
    navigator.nextSlide();     // 5 -> 6

    expect(navigator.getCurrentIndex()).toBe(6);
    expect(navigator.getHistory()).toEqual([0, 1, 2, 1, 5, 6]);

    // Undo should reverse through history
    expect(navigator.undoNavigation()).toBe(true);
    expect(navigator.getCurrentIndex()).toBe(5);

    expect(navigator.undoNavigation()).toBe(true);
    expect(navigator.getCurrentIndex()).toBe(1);

    expect(navigator.undoNavigation()).toBe(true);
    expect(navigator.getCurrentIndex()).toBe(2);

    expect(navigator.undoNavigation()).toBe(true);
    expect(navigator.getCurrentIndex()).toBe(1);

    expect(navigator.undoNavigation()).toBe(true);
    expect(navigator.getCurrentIndex()).toBe(0);

    expect(navigator.undoNavigation()).toBe(false); // Can't go further
  });
});

describe('Navigation Edge Cases', () => {
  let tempDir: string;
  let slidesDir: string;
  let navigator: SlideNavigator;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-edge-'));
    slidesDir = path.join(tempDir, 'slides');
    fs.mkdirSync(slidesDir);

    for (let i = 1; i <= 5; i++) {
      fs.writeFileSync(
        path.join(slidesDir, `${i.toString().padStart(2, '0')}-slide.md`),
        `# Slide ${i}`
      );
    }

    navigator = new SlideNavigator(slidesDir);
  });

  afterEach(() => {
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  /**
   * Note: There's a separate bug where nextSlide() allows navigation beyond bounds.
   * This test documents that behavior (not fixed in this PR).
   */
  test('KNOWN ISSUE: nextSlide allows navigation beyond last slide', async () => {
    await navigator.loadSlides();

    // Navigate to last slide (index 4 for 5 slides)
    for (let i = 0; i < 4; i++) {
      navigator.nextSlide();
    }
    expect(navigator.getCurrentIndex()).toBe(4);

    // This SHOULD return false, but due to off-by-one bug it returns true
    const result = navigator.nextSlide();

    // Documenting the current (buggy) behavior
    // The condition `currentIndex <= slides.length - 1` should be `<`
    if (navigator.getCurrentIndex() >= navigator.getTotalSlides()) {
      console.log('KNOWN ISSUE: Navigation went beyond last slide (separate bug)');
      expect(result).toBe(true); // Bug: returns true
      expect(navigator.getCurrentIndex()).toBe(5); // Bug: index 5 doesn't exist
    }
  });
});
