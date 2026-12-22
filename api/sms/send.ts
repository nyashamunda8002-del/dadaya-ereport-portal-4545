import {
  authenticateStaffRequest,
  dispatchSmsBatch,
  parseJsonBody,
} from '../_lib/smsBackend.ts';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({
      success: false,
      error: `Method ${req.method || 'UNKNOWN'} not allowed. Use POST /api/sms/send.`,
    });
  }

  const staffUser = authenticateStaffRequest(req.method, req.headers);
  if (!staffUser) {
    return res.status(401).json({
      success: false,
      code: 'STAFF_AUTH_REQUIRED',
      error:
        'Staff authentication required. Please sign in or re-verify your staff password to send SMS messages.',
    });
  }

  try {
    const body = parseJsonBody(req);
    if (!Array.isArray(body.recipients) || body.recipients.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'At least one SMS recipient is required.',
      });
    }

    if (body.recipients.length > 200) {
      return res.status(400).json({
        success: false,
        error: 'Maximum batch size is 200 recipients per request.',
      });
    }

    const result = await dispatchSmsBatch(body.recipients);
    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Failed to dispatch SMS batch.',
    });
  }
}
