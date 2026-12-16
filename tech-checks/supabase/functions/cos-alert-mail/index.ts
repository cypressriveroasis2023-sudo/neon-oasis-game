import {handler} from './handler.mjs';
Deno.serve(handler((name: string)=>Deno.env.get(name)));
