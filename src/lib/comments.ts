/** How long after posting you can still delete your own comment. */
export const COMMENT_DELETE_WINDOW_MS = 12 * 60 * 60 * 1000;

export const canDeleteComment = (createdAt: number, now: number) => now - createdAt < COMMENT_DELETE_WINDOW_MS;
