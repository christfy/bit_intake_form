// GET /api/auth: checks the passcode for the home page. Answers 200 or 401; never touches the sheet.
const {codeOk} = require('./_lib');

module.exports = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') { res.status(405).json({error: 'method_not_allowed'}); return; }
  if (!codeOk(req)) { res.status(401).json({error: 'passcode'}); return; }
  res.status(200).json({ok: true});
};
