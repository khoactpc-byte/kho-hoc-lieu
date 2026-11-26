import { dispatchEssayJobs } from '../lib/essayWork.mjs';
export const createEssayScheduledHandler=({dispatch=dispatchEssayJobs}={})=>async()=>{await dispatch([]);};
export default createEssayScheduledHandler();
export const config = { schedule: '* * * * *' };
