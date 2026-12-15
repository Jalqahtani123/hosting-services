/** Limits shared by the browser picker and the upload route. No Node imports, so client components can use it. */
export const MAX_TICKET_IMAGES = 5; // per ticket form or reply
export const MAX_TICKET_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB each
export const MAX_IMAGES_PER_TICKET = 40; // whole thread, so one ticket cannot be used as free storage
export const MAX_UPLOAD_REQUEST_BYTES = MAX_TICKET_IMAGES * MAX_TICKET_IMAGE_BYTES + 512 * 1024;
export const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
