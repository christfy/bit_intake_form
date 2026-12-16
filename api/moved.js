// GET /api/moved: once the team uses the Firebase version, set MOVED_TO in Vercel to its address (for example
// https://tulsa-for-you-424b3.web.app). The pages here then send people there, and nothing here saves any more.
// Reading still works, so the Firebase version's import can bring everything over. No passcode: it only says where
// the site went.
const {movedTo} = require('./_lib');

module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({movedTo: movedTo()});
};
