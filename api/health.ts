export default function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ success: false, error: 'Method not allowed.' });
  }
  return res.status(200).json({ ok: true, timestamp: new Date().toISOString() });
}
