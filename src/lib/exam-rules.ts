/** How often, in seconds, the camera takes a photo during an exam of this many minutes. */
export const photoEvery = (minutes: number) => (minutes <= 60 ? 60 : 120);
/** Exam photos are removed after this many days. */
export const PHOTO_DAYS = 30;
/** Time away from the exam page, short enough for a table. */
export const minutesAway = (secs: number) => (secs < 60 ? `${secs}s` : `${Math.round(secs / 60)} min`);
