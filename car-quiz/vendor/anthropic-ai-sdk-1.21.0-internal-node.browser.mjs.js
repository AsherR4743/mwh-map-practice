/**
 * Bundled by jsDelivr using Rollup v4.68.6 and esbuild v0.28.2.
 * Original file: /npm/@anthropic-ai/sdk@1.21.0/internal/node.browser.mjs
 *
 * Do NOT use SRI with dynamically generated files! More information: https://www.jsdelivr.com/using-sri-with-dynamic-files
 */
var s=(()=>{class e extends Error{constructor(t,o){super(t,o),Object.defineProperty(this,"name",{value:new.target._errorName,writable:!0,configurable:!0})}}return e._errorName="AnthropicError",e})();function r(e){return new Proxy({},{get(n,t){if(typeof t!="symbol")throw new s(`\`${e}.${t}\` is not available in this environment; it needs a Node.js-compatible runtime`)}})}const c=r("buffer"),a=r("child_process"),i=r("crypto"),u=r("events"),l=r("fs"),d=r("os"),f=r("path"),h=r("readline"),p=r("stream"),b=r("util"),m=r("worker_threads");export{c as buffer,a as child_process,i as crypto,u as events,l as fs,d as os,f as path,h as readline,p as stream,b as util,m as worker_threads};
