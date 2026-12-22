import { getSmsGatewayStatusPayload } from '../_lib/smsBackend.ts';

export default function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ success: false, error: 'Method not allowed.' });
  }
  try {
    return res.status(200).json(getSmsGatewayStatusPayload());
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err instanceof Error ? err.message : 'Unable to read SMS gateway status.',
    });
  }
}
