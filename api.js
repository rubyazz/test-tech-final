/*
 * RESTLab — REST API тестілеу (4-тақырып)
 * Браузерде жұмыс істейтін оқу REST API-нің негізгі логикасы.
 * Бұл файлды Service Worker (importScripts) және бет (fallback) ортақ қолданады.
 *
 * Ресурстар:
 *   GET    /api/health          — сервис күйі
 *   GET    /api/users           — тізім (?search=...&limit=...)
 *   POST   /api/users           — жаңа пайдаланушы (201 / 400 / 409 / 422)
 *   GET    /api/users/:id       — бір пайдаланушы (200 / 400 / 404)
 *   PUT    /api/users/:id       — жаңарту (200 / 400 / 404 / 422)
 *   DELETE /api/users/:id       — өшіру (204 / 404)
 *
 * Екі нұсқа:
 *   v1.0 — екі ақауы бар (DEF-01: age 18 қабылданбайды; DEF-02: email-де «+» тыйым салынған)
 *   v1.1 — ақаулар түзетілген эталондық мінез-құлық
 */
(function (global) {
  'use strict';

  var SEED_USERS = [
    { id: 1, name: 'Айгерим Нурланова', email: 'aigerim@demo.kz', age: 24, role: 'admin' },
    { id: 2, name: 'Данияр Советалы', email: 'daniyar@demo.kz', age: 21, role: 'user' },
    { id: 3, name: 'Ерсултан Абдувалов', email: 'yersultan@demo.kz', age: 20, role: 'user' },
    { id: 4, name: 'Олжас Кайратов', email: 'olzhas@demo.kz', age: 65, role: 'editor' },
    { id: 5, name: 'Мадина Ерланова', email: 'madina@demo.kz', age: 41, role: 'user' }
  ];

  // v1.1: «+» таңбасы email локаль бөлігінде рұқсат етіледі (RFC 5322)
  var EMAIL_STRICT = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
  // v1.0 (ақау): «+» таңбасы қабылданбайды
  var EMAIL_NO_PLUS = /^[A-Za-z0-9._%-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

  function isValidEmail(email, version) {
    if (typeof email !== 'string') return false;
    return version === 'v1.0' ? EMAIL_NO_PLUS.test(email) : EMAIL_STRICT.test(email);
  }

  // Талап: age — 18 мен 65 аралығындағы бүтін сан.
  // DEF-01: v1.0 нұсқасында шекара қате жазылған (19-65), сондықтан 18 жас қабылданбайды.
  function isValidAge(age, version) {
    if (typeof age !== 'number' || !Number.isInteger(age)) return false;
    return version === 'v1.0' ? age >= 19 && age <= 65 : age >= 18 && age <= 65;
  }

  function createApi(version) {
    var v = version === 'v1.0' ? 'v1.0' : 'v1.1';
    var users = SEED_USERS.map(function (u) { return Object.assign({}, u); });
    var nextId = 6;

    function respond(status, body) {
      return { status: status, body: body };
    }

    function findDuplicateEmail(email, exceptId) {
      var lower = String(email).toLowerCase();
      return users.find(function (u) {
        return u.email.toLowerCase() === lower && u.id !== exceptId;
      });
    }

    // null — қате жоқ; әйтпесе {status, body}
    function validateFields(data, partial) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return respond(400, { error: 'Request body must be a JSON object' });
      }
      if (!partial) {
        var missing = ['name', 'email', 'age'].filter(function (f) { return data[f] === undefined; });
        if (missing.length > 0) {
          return respond(400, { error: 'Missing required field(s): ' + missing.join(', ') });
        }
      }
      if (data.name !== undefined) {
        if (typeof data.name !== 'string' || data.name.trim().length < 2) {
          return respond(422, { error: 'Name must be a string with at least 2 characters' });
        }
      }
      if (data.email !== undefined && !isValidEmail(data.email, v)) {
        return respond(422, { error: 'Invalid email format' });
      }
      if (data.age !== undefined && !isValidAge(data.age, v)) {
        var lo = v === 'v1.0' ? 19 : 18;
        return respond(422, { error: 'Age must be an integer between ' + lo + ' and 65' });
      }
      return null;
    }

    function handle(method, pathname, query, body) {
      var seg = pathname.split('/').filter(Boolean);

      if (seg[0] !== 'api') return respond(404, { error: 'Not found' });

      // GET /api/health
      if (seg[1] === 'health') {
        if (method === 'GET') {
          return respond(200, { status: 'ok', version: v, users: users.length });
        }
        return respond(405, { error: 'Method not allowed' });
      }

      if (seg[1] !== 'users') return respond(404, { error: 'Not found' });

      // Коллекция: /api/users
      if (seg.length === 2) {
        if (method === 'GET') {
          var list = users.slice();
          var search = query && query.get('search');
          if (search) {
            var q = search.toLowerCase();
            list = list.filter(function (u) {
              return u.name.toLowerCase().indexOf(q) !== -1 || u.email.toLowerCase().indexOf(q) !== -1;
            });
          }
          var limit = query && parseInt(query.get('limit'), 10);
          if (!Number.isNaN(limit) && limit > 0) list = list.slice(0, Math.min(limit, 100));
          return respond(200, list);
        }
        if (method === 'POST') {
          var err = validateFields(body, false);
          if (err) return err;
          if (findDuplicateEmail(body.email, -1)) {
            return respond(409, { error: 'Email already exists' });
          }
          var user = {
            id: nextId++,
            name: String(body.name).trim(),
            email: String(body.email),
            age: body.age,
            role: typeof body.role === 'string' && body.role ? body.role : 'user'
          };
          users.push(user);
          return respond(201, user);
        }
        return respond(405, { error: 'Method not allowed' });
      }

      // Элемент: /api/users/:id
      if (seg.length === 3) {
        var idStr = seg[2];
        if (!/^\d+$/.test(idStr)) {
          return respond(400, { error: 'Invalid user id format, expected a positive integer' });
        }
        var id = parseInt(idStr, 10);
        var found = users.find(function (u) { return u.id === id; });

        if (method === 'GET') {
          if (!found) return respond(404, { error: 'User with id ' + id + ' not found' });
          return respond(200, found);
        }
        if (method === 'PUT') {
          if (!found) return respond(404, { error: 'User with id ' + id + ' not found' });
          var perr = validateFields(body, true);
          if (perr) return perr;
          if (body.email !== undefined && findDuplicateEmail(body.email, id)) {
            return respond(409, { error: 'Email already exists' });
          }
          if (body.name !== undefined) found.name = String(body.name).trim();
          if (body.email !== undefined) found.email = String(body.email);
          if (body.age !== undefined) found.age = body.age;
          if (body.role !== undefined && typeof body.role === 'string' && body.role) found.role = body.role;
          return respond(200, found);
        }
        if (method === 'DELETE') {
          if (!found) return respond(404, { error: 'User with id ' + id + ' not found' });
          users = users.filter(function (u) { return u.id !== id; });
          return respond(204, null);
        }
        return respond(405, { error: 'Method not allowed' });
      }

      return respond(404, { error: 'Not found' });
    }

    return { version: v, handle: handle };
  }

  global.RESTLab = { createApi: createApi };
})(typeof self !== 'undefined' ? self : globalThis);
