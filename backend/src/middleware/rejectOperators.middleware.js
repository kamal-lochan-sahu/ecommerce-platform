import ApiError from '../utils/ApiError.js';

// NoSQL operator-injection guard (Round 5, Group 9C).
//
// Rejects any request whose body or query contains a field NAME that starts
// with "$" (MongoDB operators like $ne, $gt, $where, $regex) or the
// "name[$op]" form. Field VALUES are never touched, so "$100" as text is fine.
//
// Why not mongoose sanitizeFilter / express-mongo-sanitize?
//  - sanitizeFilter would also break our own queries that use $in / $gte.
//  - express-mongo-sanitize assigns to req.query, which is read-only in Express 5.

const MAX_DEPTH = 10; // deeper than any real payload; also stops stack-overflow tricks
const MAX_KEYS = 10000;

const badKey = (key) => key.startsWith('$') || key.includes('[$');

const scan = (value, depth, counter) => {
  if (value === null || typeof value !== 'object') return null;
  if (Buffer.isBuffer(value)) return null;
  if (depth > MAX_DEPTH) return 'request data is nested too deeply';
  for (const key of Object.keys(value)) {
    if (++counter.n > MAX_KEYS) return 'request has too many fields';
    if (badKey(key)) return 'field names starting with "$" are not allowed';
    const problem = scan(value[key], depth + 1, counter);
    if (problem) return problem;
  }
  return null;
};

export const findUnsafeInput = (req) => {
  const counter = { n: 0 };
  return scan(req.body, 0, counter) || scan(req.query, 0, counter);
};

export const rejectOperatorKeys = (req, res, next) => {
  const problem = findUnsafeInput(req);
  if (problem) throw new ApiError(400, `Invalid request: ${problem}.`);
  next();
};
