import { errorReply, officeAccess } from './_office-db.js';
import { devicesHandler } from './_devices.js';
import { assessmentHandler } from './_assessment.js';
import { clinicalHandler } from './_clinical.js';
import { hrHandler } from './_hr.js';
import { cooHandler } from './_coo.js';
import { reviewHandler } from './_review.js';
import { appraisalHandler } from './_appraisal.js';
import { accountHandler } from './_account.js';
import { procurementHandler } from './_procurement.js';
export default async function handler(req: any, res: any) {
  if (req.query?.resource === 'account') return accountHandler(req, res);
  if (req.query?.resource === 'devices') return devicesHandler(req, res);
  if (req.query?.resource === 'assessment') return assessmentHandler(req, res);
  if (req.query?.resource === 'clinical') return clinicalHandler(req, res);
  if (req.query?.resource === 'hr') return hrHandler(req, res);
  if (req.query?.resource === 'coo') return cooHandler(req, res);
  if (req.query?.resource === 'procurement') return procurementHandler(req, res);
  if (req.query?.resource === 'review') return reviewHandler(req, res);
  if (req.query?.resource === 'appraisal') return appraisalHandler(req, res);
  try { await officeAccess(req); return res.status(200).json({ connected: true }); }
  catch (error: any) { return errorReply(res, Object.assign(error, { status: error?.status || 503 }), 'Unable to verify access.'); }
}
