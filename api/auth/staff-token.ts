import { parseJsonBody, verifyStaffCredentials } from '../_lib/smsBackend.ts';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Method not allowed.' });
  }
  try {
    const body = parseJsonBody(req);
    const result = await verifyStaffCredentials(body);
    if (result.cookieHeader) {
      res.setHeader('Set-Cookie', result.cookieHeader);
    }
    return res.status(result.status).json(result.body);
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Could not create staff session.',
    });
  }
}
