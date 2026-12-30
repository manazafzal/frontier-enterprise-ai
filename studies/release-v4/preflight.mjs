import {readFileSync} from 'node:fs';
import {preflightVerified,disposition} from './design-core.mjs';
import {createHash} from 'node:crypto';
const pinned='72022045f190ddbc3bf94267aa446c2b85716024897ab5a56181490d94420332';
const policyFile=new URL('../../evidence/fresh-release-gate-repeat/preregistration.json',import.meta.url);
const digest=x=>createHash('sha256').update(x).digest('hex');
export function preflight(groups, policyBytes=readFileSync(policyFile)){
 if(digest(policyBytes)!==pinned)return {decision:'UNKNOWN',reason:'Unrecognised frozen policy'};
 const spec=JSON.parse(policyBytes);
 return preflightVerified(groups,spec);
}
export {disposition};
