/* Lets tests load server files outside Next.js: "server-only" is a marker that only the Next.js build understands. */
const Module = require("node:module"); const real = Module._load;
Module._load = function (id, ...rest) { return id === "server-only" ? {} : real.call(this, id, ...rest); };
Module.registerHooks?.({ resolve: (id, ctx, next) => (id === "server-only" ? { url: "data:text/javascript,", shortCircuit: true } : next(id, ctx)) });
