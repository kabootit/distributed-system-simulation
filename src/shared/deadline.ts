/**
 * A deadline for work that may never finish: threads that wait on each other, for one. The
 * work's own checks of the clock cannot help when the work is stuck, so the caller keeps a
 * timer of its own.
 */

/** The longest delay a timer takes, in milliseconds: a signed 32-bit count. */
const MAX_TIMER = 2 ** 31 - 1;

/**
 * `work`, or a rejection with `message` if `work` has not settled after `seconds`. A deadline
 * that is not finite, or longer than a timer can hold, leaves `work` as it is.
 */
export function withDeadline<T>(work: Promise<T>, seconds: number, message: string): Promise<T> {
  const millis = seconds * 1000;
  if (!(millis <= MAX_TIMER)) return work;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), Math.max(0, millis));
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
