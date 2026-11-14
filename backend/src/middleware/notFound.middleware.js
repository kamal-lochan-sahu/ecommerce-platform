// Unknown URL -> same JSON shape as every other error (instead of Express's HTML page).
export const notFoundHandler = (req, res) => {
  res.status(404).json({ success: false, message: 'Route not found', errors: [] });
};
