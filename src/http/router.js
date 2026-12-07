export function createRouter() {
  const routes = [];

  function splitPath(pathname) {
    return pathname
      .replace(/^\/+|\/+$/g, '')
      .split('/')
      .filter(Boolean);
  }

  function add(method, pattern, handler) {
    const segments = splitPath(pattern);
    const isStatic = segments.every((s) => !s.startsWith(':'));
    routes.push({
      method: method.toUpperCase(),
      pattern,
      segments,
      isStatic,
      handler,
    });
  }

  function match(method, pathname) {
    const upperMethod = method.toUpperCase();
    const parts = splitPath(pathname);

    let paramMatch = null;

    for (const route of routes) {
      if (route.method !== upperMethod) continue;
      if (route.segments.length !== parts.length) continue;

      const params = {};
      let matched = true;

      for (let i = 0; i < route.segments.length; i += 1) {
        const expected = route.segments[i];
        const actual = parts[i];
        if (expected.startsWith(':')) {
          params[expected.slice(1)] = decodeURIComponent(actual);
        } else if (expected !== actual) {
          matched = false;
          break;
        }
      }

      if (matched) {
        if (route.isStatic) {
          return { handler: route.handler, params };
        }
        if (!paramMatch) {
          paramMatch = { handler: route.handler, params };
        }
      }
    }

    return paramMatch;
  }

  return {
    add,
    get: (pattern, handler) => add('GET', pattern, handler),
    post: (pattern, handler) => add('POST', pattern, handler),
    patch: (pattern, handler) => add('PATCH', pattern, handler),
    put: (pattern, handler) => add('PUT', pattern, handler),
    delete: (pattern, handler) => add('DELETE', pattern, handler),
    match,
  };
}
