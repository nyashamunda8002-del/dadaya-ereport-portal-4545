import { buildClearSessionCookie } from '../_lib/smsBackend.ts';

export default function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Method not allowed.' });
  }
  res.setHeader('Set-Cookie', buildClearSessionCookie());
  return res.status(200).json({ success: true });
}
