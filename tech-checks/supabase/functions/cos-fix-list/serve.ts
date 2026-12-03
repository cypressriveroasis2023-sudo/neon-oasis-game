import {createFixList} from './index.ts';
Deno.serve(createFixList({getEnv: n => Deno.env.get(n)}));
