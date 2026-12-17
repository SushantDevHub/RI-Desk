import {
  requestClientSupportOtp,
  verifyClientSupportOtp,
  sanitizeClientProfile,
  listClientSupportTickets,
  getClientSupportTicketDetail,
  addClientSupportTicketComment,
  resolveClientFromSupportJwt,
} from './supportService.js';

export async function authenticateClientSupport(req, res, next) {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret) {
    return res.status(500).json({ error: 'Server authentication configuration error.' });
  }

  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (!token) {
    return res.status(401).json({ error: 'Client verification required.' });
  }

  try {
    const client = await resolveClientFromSupportJwt(token);
    if (!client) {
      return res.status(401).json({ error: 'Invalid or expired client verification session.' });
    }
    req.supportClient = client;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired client verification session.' });
  }
}

export async function requestClientOtpController(req, res) {
  try {
    const outcome = await requestClientSupportOtp(req.body || {});
    if (!outcome.ok) {
      return res.status(outcome.statusCode || 400).json({ error: outcome.error });
    }
    return res.json({ success: true, message: outcome.message });
  } catch (err) {
    console.error('Support Center request OTP error:', err);
    return res
      .status(err?.statusCode || 500)
      .json({ error: err?.message || 'Failed to send verification OTP.' });
  }
}

export async function verifyClientOtpController(req, res) {
  try {
    const outcome = await verifyClientSupportOtp(req.body || {});
    if (!outcome.ok) {
      return res.status(outcome.statusCode || 400).json({ error: outcome.error });
    }
    return res.json({
      success: true,
      token: outcome.token,
      expiresInSeconds: outcome.expiresInSeconds,
      expiresAt: outcome.expiresAt,
      client: outcome.client,
    });
  } catch (err) {
    console.error('Support Center verify OTP error:', err);
    return res.status(500).json({ error: 'Failed to verify OTP.' });
  }
}

export async function getClientProfileController(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    success: true,
    client: sanitizeClientProfile(req.supportClient),
  });
}

export async function listClientTicketsController(req, res) {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const data = await listClientSupportTickets(req.supportClient);
    return res.json({
      success: true,
      client: sanitizeClientProfile(req.supportClient),
      ...data,
    });
  } catch (err) {
    console.error('Support Center list tickets error:', err);
    return res.status(500).json({ error: 'Failed to load client tickets.' });
  }
}

export async function getClientTicketDetailController(req, res) {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const outcome = await getClientSupportTicketDetail(req.supportClient, req.params.id);
    if (!outcome.ok) {
      return res.status(outcome.statusCode || 404).json({ error: outcome.error });
    }
    return res.json({ success: true, ticket: outcome.ticket });
  } catch (err) {
    console.error('Support Center ticket detail error:', err);
    return res.status(500).json({ error: 'Failed to load ticket details.' });
  }
}

export async function addClientTicketCommentController(req, res) {
  try {
    const outcome = await addClientSupportTicketComment(
      req.supportClient,
      req.params.id,
      req.body || {}
    );
    if (!outcome.ok) {
      return res.status(outcome.statusCode || 400).json({ error: outcome.error });
    }
    return res.status(201).json({
      success: true,
      message: 'Comment added successfully.',
      comment: outcome.comment,
    });
  } catch (err) {
    console.error('Support Center add comment error:', err);
    return res.status(500).json({ error: 'Failed to add comment.' });
  }
}
