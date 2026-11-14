import express from 'express';

// Body size limits (Round 5, Group 9C).
// File uploads go through multer (5 MB per file), so plain JSON can stay small.
// If a client ever needs more, set JSON_BODY_LIMIT (e.g. "2mb") on Render.
export const JSON_BODY_LIMIT = process.env.JSON_BODY_LIMIT || '1mb';
export const FORM_BODY_LIMIT = '100kb';

export const jsonParser = express.json({ limit: JSON_BODY_LIMIT });
// extended:false = flat key=value only (no nested "a[b]=1" parsing)
export const urlencodedParser = express.urlencoded({ extended: false, limit: FORM_BODY_LIMIT });
