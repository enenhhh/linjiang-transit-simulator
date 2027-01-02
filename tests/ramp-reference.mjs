// Compare against the pristine project without copying into it.
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const here=pathToFileURL(resolve('.')+'/').href;
const base=pathToFileURL(resolve(process.env.BASE)+'/').href;
registerHooks({resolve(id,ctx,next) {
 const u=next(id,ctx);
 if(u.url.startsWith(here+'src/') || u.url===here+'tests/traffic-fixture.mjs')
   return {...u,url:base+u.url.slice(here.length)};
 return u;
}});
await import(process.argv.includes('--pair') ? './ramp-pair.mjs' : './ramp-navigation-fixed.mjs');
