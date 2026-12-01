// Round 5 Group 9E: keep Zod from probing `new Function(...)`.
//
// Zod 4 tries to compile a faster parser with `new Function`. Under a strict
// Content-Security-Policy (no 'unsafe-eval') that attempt is blocked and reported as a
// violation, even though Zod falls back and still works. `jitless` tells Zod not to try.
// This file must be the FIRST import in main.jsx so it runs before any schema is created.
import { z } from "zod";

z.config({ jitless: true });
