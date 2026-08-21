// ============================================================================
//  auth.js  -  session helpers and role-based access guards.
// ============================================================================
'use strict';

// Require any logged-in user.
function requireAuth(req, res, next) {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: 'Not authenticated. Please log in.' });
  }
  next();
}

// Require the logged-in user to hold one of the given roles.
function requireRole(...roles) {
  return function (req, res, next) {
    if (!req.session || !req.session.user) {
      return res.status(401).json({ error: 'Not authenticated. Please log in.' });
    }
    if (!roles.includes(req.session.user.role)) {
      return res.status(403).json({ error: 'Forbidden: requires role ' + roles.join(' or ') });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
