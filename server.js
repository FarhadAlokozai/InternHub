'use strict';
/** InternHub — SOFE 2800 final project. Node.js >=22.13; zero npm dependencies. */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 3000);
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'internhub.sqlite');
const db = new DatabaseSync(DB_PATH);
db.exec(`PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('student','employer','admin')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    program TEXT DEFAULT '',
    year TEXT DEFAULT '',
    skills TEXT DEFAULT '',
    bio TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS employers (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    company TEXT NOT NULL,
    website TEXT DEFAULT '',
    description TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    location TEXT NOT NULL,
    arrangement TEXT NOT NULL CHECK(arrangement IN ('Remote','Hybrid','On-site')),
    term TEXT NOT NULL,
    pay TEXT DEFAULT '',
    description TEXT NOT NULL,
    requirements TEXT DEFAULT '',
    deadline TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Submitted' CHECK(status IN ('Submitted','Under Review','Interview','Accepted','Rejected')),
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(job_id,student_id)
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf TEXT NOT NULL,
    expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_deadline ON jobs(deadline);
CREATE INDEX IF NOT EXISTS idx_apps_student ON applications(student_id);
CREATE INDEX IF NOT EXISTS idx_apps_job ON applications(job_id);`);

const enc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hashPassword = pass => {

  const salt = crypto.randomBytes(16).toString('hex');

  return `${salt}:${crypto.scryptSync(pass, salt, 64).toString('hex')}`;

};
const verifyPassword = (pass, stored) => {

  try {

    const [salt, h] = stored.split(':');

    const actual = crypto.scryptSync(pass, salt, 64);

    return crypto.timingSafeEqual(actual, Buffer.from(h, 'hex'));

  } catch {

    return false;

  }

};
const one = (sql, ...vals) => db.prepare(sql).get(...vals);
const all = (sql, ...vals) => db.prepare(sql).all(...vals);
const run = (sql, ...vals) => db.prepare(sql).run(...vals);
const today = () => new Date().toISOString().slice(0, 10);
const url = (p, q = {}) => p + (Object.keys(q).length ? '?' + new URLSearchParams(q) : '');
const pill = s => `<span class="pill ${{

  'Submitted': 'blue',
  'Under Review': 'amber',
  'Interview': 'violet',
  'Accepted': 'green',
  'Rejected': 'red'
}[s] || 'gray'}">${enc(s)}</span>`;

// User creation and demo data
function createUser(name, email, password, role) {

  return Number(run('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)', name, email.toLowerCase(), hashPassword(password), role).lastInsertRowid);

}
function seedDemo() {

  if (one('SELECT COUNT(*) AS n FROM users').n) return;

  const student = createUser('Demo Student', 'student@internhub.test', 'Demo12345!', 'student');

  const employer = createUser('Alex Morgan', 'employer@internhub.test', 'Demo12345!', 'employer');

  createUser('Site Administrator', 'admin@internhub.test', 'Demo12345!', 'admin');

  run('INSERT INTO profiles (user_id,program,year,skills,bio) VALUES (?,?,?,?,?)', student, 'Software Engineering', '3', 'JavaScript, SQL, Python', 'Student seeking software engineering internships.');

  run('INSERT INTO employers (user_id,company,website,description) VALUES (?,?,?,?)', employer, 'Northstar Technologies', 'https://example.com', 'Sample employer account for project demonstration.');

  const listings = [
    ['Software Developer Intern', 'Toronto, ON', 'Hybrid', 'Summer 2027', '$25–$30/hour', 'Work with developers to build user-facing web features and improve APIs.', 'JavaScript, Git, problem solving', '2027-03-31'],
    ['Data Analyst Intern', 'Whitby, ON', 'On-site', 'Summer 2027', '$23–$28/hour', 'Explore transportation datasets and create meaningful dashboards.', 'SQL, Excel, Python', '2027-03-15'],
    ['Frontend Engineering Intern', 'Remote, Canada', 'Remote', 'Winter 2027', '$26/hour', 'Build accessible and responsive interfaces for modern web applications.', 'HTML, CSS, JavaScript', '2027-01-20'],
    ['Quality Assurance Intern', 'Oshawa, ON', 'Hybrid', 'Summer 2027', '$22/hour', 'Design and execute test cases, document bugs and support releases.', 'Testing, attention to detail', '2027-04-15']
  ];

  for (const j of listings) run('INSERT INTO jobs (employer_id,title,location,arrangement,term,pay,description,requirements,deadline) VALUES (?,?,?,?,?,?,?,?,?)', employer, ...j);

  run('INSERT INTO applications (job_id,student_id,message,status) VALUES (?,?,?,?)', 2, student, 'I have experience in Python and SQL and would love to contribute.', 'Under Review');

}
seedDemo();

const styles = fs.readFileSync(path.join(__dirname, 'public', 'styles.css'));
const logo = `<img src="/logo.png" alt="InternHub" style="width: 145px; height: auto; display: block;">`;
const icon = (name) => ({ briefcase: '▣', arrow: '↗', user: '◉', check: '✓', pin: '⌖', clock: '◷' }[name] || '•');
// Page layout and response helpers
function flash(req) {

  let m = req.query.notice;

  return m ? `<div class="notice">${enc(m)}</div>` : '';

}
function nav(user) {

  const links = user?.role === 'student' ? [['/jobs', 'Find internships'], ['/student', 'Dashboard'], ['/applications', 'My applications'], ['/profile', 'My profile']] : user?.role === 'employer' ? [['/employer', 'Dashboard'], ['/employer/jobs', 'My postings'], ['/employer/jobs/new', 'Post internship']] : user?.role === 'admin' ? [['/admin', 'Dashboard'], ['/admin/users', 'Users'], ['/admin/jobs', 'All jobs']] : [['/jobs', 'Explore internships'], ['/#how', 'How it works']];

  return (`<header class="nav-wrap">` +
    `<nav class="nav container">` +
    `<a class="brand" href="/">${logo}</a>` +
    `<div class="nav-links">${links.map(([href, t]) => `<a ${href === '/' + (user?.role || '') ? 'class="nav-current"' : ''} href="${href}">${t}</a>`).join('')}</div>` +
    `<div class="nav-actions">${user ? (`<span class="nav-user">${enc(user.name.split(' ')[0])} <span class="role">${enc(user.role)}</span>` +
      `</span>` +
      `<form method="post" action="/logout" class="inline">` +
      `<input type="hidden" name="csrf" value="${enc(user.csrf)}">` +
      `<button class="btn btn-ghost btn-sm">Log out</button>` +
      `</form>`) : (`<a href="/login" class="btn btn-ghost btn-sm">Log in</a>` +
        `<a href="/register" class="btn btn-dark btn-sm">Get started</a>`)}</div>` +
    `</nav>` +
    `</header>`);

}
function page(req, title, body) {

  return (`<!doctype html>` +
    `<html lang="en">` +
    `<head>` +
    `<meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<meta name="description" content="InternHub: Discover internships and track your applications.">` +
    `<title>${enc(title)} · InternHub</title>` +
    `<link rel="stylesheet" href="/styles.css">` +
    `</head>` +
    `<body>${nav(req.user)}<main>${flash(req)}${body}</main>` +
    `<footer>` +
    `<div class="container footer-inner">` +
    `<span class="brand footer-brand">${logo}</span>` +
    `<span>SOFE 2800 · Web Programming Final Project</span>` +
    `<span>Educational demo · 2026</span>` +
    `</div>` +
    `</footer>` +
    `<script src="/app.js" defer>` +
    `</script>` +
    `</body>` +
    `</html>`);

}
function csrf(req) {

  return `<input type="hidden" name="csrf" value="${enc(req.user?.csrf || req.guestCsrf || '')}">`;

}
function send(res, status, html, headers = {}) {

  res.writeHead(status, {

    'Content-Type': 'text/html; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'self'; frame-ancestors 'none'",
    'Referrer-Policy': 'same-origin',
    ...headers
  });

  res.end(html);

}
function redirect(res, p, headers = {}) {

  res.writeHead(303, { Location: p, ...headers });

  res.end();

}
function fail(req, res, msg, status = 400) {

  send(res, status, page(req, 'Error', (`<section class="container narrow section">` +
    `<div class="card error-card">` +
    `<h1>${status === 403 ? 'Access denied' : 'Something went wrong'}</h1>` +
    `<p>${enc(msg)}</p>` +
    `<a class="btn btn-dark" href="/">Return home</a>` +
    `</div>` +
    `</section>`)));

}
function must(req, res, role) {

  if (!req.user) {

    redirect(res, '/login?next=' + encodeURIComponent(req.pathname));

    return false;

  }

  if (role && req.user.role !== role) {

    fail(req, res, 'This section is available to ' + role + ' accounts only.', 403);

    return false;

  }

  return true;

}
function field(label, name, value = '', type = 'text', attrs = '') {

  return (`<label class="field">` +
    `<span>${enc(label)}</span>` +
    `<input name="${enc(name)}" type="${type}" value="${enc(value)}" ${attrs}>` +
    `</label>`);

}
function textarea(label, name, value = '', attrs = '') {

  return (`<label class="field">` +
    `<span>${enc(label)}</span>` +
    `<textarea name="${enc(name)}" ${attrs}>${enc(value)}</textarea>` +
    `</label>`);

}
function select(label, name, options, current) {

  return (`<label class="field">` +
    `<span>${enc(label)}</span>` +
    `<select name="${enc(name)}">${options.map(o => `<option ${o === current ? 'selected' : ''}>${enc(o)}</option>`).join('')}</select>` +
    `</label>`);

}
function jobCard(j, compact = false) {

  return (`<article class="job-card">` +
    `<div class="company-icon">${enc(j.company.slice(0, 1))}</div>` +
    `<div class="job-body">` +
    `<div class="job-top">` +
    `<div>` +
    `<h3>` +
    `<a href="/jobs/${j.id}">${enc(j.title)}</a>` +
    `</h3>` +
    `<div class="company-name">${enc(j.company)}</div>` +
    `</div>` +
    `<span class="pill ${j.arrangement === 'Remote' ? 'green' : j.arrangement === 'Hybrid' ? 'blue' : 'gray'}">${enc(j.arrangement)}</span>` +
    `</div>` +
    `<div class="tags">` +
    `<span>⌖ ${enc(j.location)}</span>` +
    `<span>◷ ${enc(j.term)}</span>${j.pay ? `<span>◈ ${enc(j.pay)}</span>` : ''}</div>${compact ? '' : `<p class="job-excerpt">${enc(j.description.slice(0, 140))}${j.description.length > 140 ? '…' : ''}</p>`}<div class="job-bottom">` +
    `<span>Apply by ${enc(j.deadline)}</span>` +
    `<a class="text-link" href="/jobs/${j.id}">View details →</a>` +
    `</div>` +
    `</div>` +
    `</article>`);

}
function count(sql, ...vals) {

  return one(sql, ...vals).n;

}

// Public internship pages
function home(req, res) {
  const jobs = all(
    `
      SELECT j.*, e.company
      FROM jobs j
      JOIN employers e ON e.user_id = j.employer_id
      WHERE j.deadline >= ?
      ORDER BY j.created_at DESC, j.id DESC
      LIMIT 3
    `,
    today()
  );

  send(
    res,
    200,
    page(
      req,
      'Home',
      `
        <section class="container section hero-grid">
          <div class="hero-copy">
<h1>
    Go from broke.<br>
    <span style="color: #0fa88c;">
        To slightly less broke.
    </span>
</h1>


              Browse internship opportunities, submit applications, and track your application status.
            </p>

            <form action="/jobs" method="get" class="hero-search">
              <input
                aria-label="Search internships"
                name="q"
                placeholder="Job title, skill, or keyword"
              >
              <button class="btn btn-primary">Search</button>
            </form>
          </div>

          <div class="hero-visual">
           <img
    src="/toronto-map.png"
    alt="Downtown Toronto map"
    style="
        display: block;
        width: 100%;
        max-width: 480px;
        height: auto;
        margin: 0 auto;
        mask-image: radial-gradient(
            ellipse at center,
            black 40%,
            transparent 78%
        );
    "
>
          </div>
        </section>

        <section class="container section">
          <div class="section-head">
            <div>
              <h2>Recent Internships</h2>
              <p>Browse the latest available positions.</p>
            </div>
            <a class="btn btn-outline" href="/jobs">View all internships</a>
          </div>

          <div class="job-list">
            ${jobs.length
        ? jobs.map((j) => jobCard(j, true)).join('')
        : '<p>No internships available yet.</p>'
      }
          </div>
        </section>

        <section class="container section">
          <h2>How InternHub Works</h2>

          <div class="steps-grid">
            <div class="step">
              <h3>1. Create a Profile</h3>
              <p>Register and enter your academic background and skills.</p>
            </div>

            <div class="step">
              <h3>2. Find Internships</h3>
              <p>Search available positions by keyword, location, and work arrangement.</p>
            </div>

            <div class="step">
              <h3>3. Manage Applications</h3>
              <p>Submit applications and monitor their status through your dashboard.</p>
            </div>
          </div>
        </section>
      `
    )
  );
}

function jobs(req, res) {

  const q = (req.query.q || '').trim().slice(0, 100), where = (req.query.arrangement || '').trim(), location = (req.query.location || '').trim().slice(0, 80);

  let sql = `SELECT j.*,e.company FROM jobs j JOIN employers e ON e.user_id=j.employer_id WHERE j.deadline >= ?`, params = [today()];

  if (q) {

    sql += ' AND (j.title LIKE ? OR j.description LIKE ? OR j.requirements LIKE ? OR e.company LIKE ?)';

    for (let i = 0; i < 4; i++)params.push('%' + q + '%');

  }

  if (where && ['Remote', 'Hybrid', 'On-site'].includes(where)) {

    sql += ' AND j.arrangement=?';

    params.push(where);

  }

  if (location) {

    sql += ' AND j.location LIKE ?';

    params.push('%' + location + '%');

  }

  sql += ' ORDER BY j.created_at DESC,j.id DESC';

  let data = all(sql, ...params);

  send(res, 200, page(req, 'Find internships', (`<section class="page-banner">` +
    `<div class="container">` +
    `<div class="overline">YOUR OPPORTUNITIES</div>` +
    `<h1>Find your next internship.</h1>` +
    `<p>Browse roles that can help you grow your skills and launch your career.</p>` +
    `</div>` +
    `</section>` +
    `<div class="container section">` +
    `<form class="filters card" method="get" action="/jobs">` +
    `<div class="filter-grow">${field('Search jobs', 'q', q, 'search', 'placeholder="Job title, skill, company..."')}</div>${field('Location', 'location', location, 'text', 'placeholder="City or region"')}${select('Work arrangement', 'arrangement', ['Any', 'Remote', 'Hybrid', 'On-site'], where || 'Any')}<button class="btn btn-dark filter-button">Search roles →</button>` +
    `</form>` +
    `<div class="results-head">` +
    `<h2>${data.length} internship${data.length === 1 ? '' : 's'} found</h2>` +
    `<span>Showing currently open opportunities</span>` +
    `</div>` +
    `<div class="job-list">${data.length ? data.map(j => jobCard(j)).join('') : (`<div class="empty-state">` +
      `<h3>No roles match your search</h3>` +
      `<p>Try different search terms or filters.</p>` +
      `<a class="btn btn-outline" href="/jobs">Clear filters</a>` +
      `</div>`)}</div>` +
    `</div>`)));

}
function detail(req, res, id) {

  const j = one(`SELECT j.*,e.company,e.website,e.description AS employer_description FROM jobs j JOIN employers e ON e.user_id=j.employer_id WHERE j.id=?`, id);

  if (!j) return fail(req, res, 'This internship does not exist.', 404);

  let applied = req.user?.role === 'student' ? one('SELECT * FROM applications WHERE job_id=? AND student_id=?', id, req.user.id) : null;

  send(res, 200, page(req, j.title, (`<div class="container section">` +
    `<a href="/jobs" class="back-link">← Back to internships</a>` +
    `<div class="detail-grid">` +
    `<section class="card detail-card">` +
    `<div class="detail-heading">` +
    `<div class="company-icon lg">${enc(j.company[0])}</div>` +
    `<div>` +
    `<div class="overline">${enc(j.company)}</div>` +
    `<h1>${enc(j.title)}</h1>` +
    `<div class="tags">` +
    `<span>⌖ ${enc(j.location)}</span>` +
    `<span>◷ ${enc(j.term)}</span>` +
    `<span>${enc(j.arrangement)}</span>` +
    `</div>` +
    `</div>` +
    `</div>` +
    `<hr>` +
    `<h2>About this opportunity</h2>` +
    `<p class="preline">${enc(j.description)}</p>` +
    `<h2>What we're looking for</h2>` +
    `<p class="preline">${enc(j.requirements || 'See the position description for details.')}</p>` +
    `<h2>About the employer</h2>` +
    `<p>${enc(j.employer_description || j.company)}</p>${j.website ? `<a target="_blank" rel="noopener noreferrer" class="text-link" href="${enc(safeWebsite(j.website))}">Company website ↗</a>` : ''}</section>` +
    `<aside class="card side-card">` +
    `<div class="overline">INTERNSHIP SNAPSHOT</div>` +
    `<div class="side-row">` +
    `<span>Company</span>` +
    `<strong>${enc(j.company)}</strong>` +
    `</div>` +
    `<div class="side-row">` +
    `<span>Work arrangement</span>` +
    `<strong>${enc(j.arrangement)}</strong>` +
    `</div>` +
    `<div class="side-row">` +
    `<span>Term</span>` +
    `<strong>${enc(j.term)}</strong>` +
    `</div>` +
    `<div class="side-row">` +
    `<span>Compensation</span>` +
    `<strong>${enc(j.pay || 'Not specified')}</strong>` +
    `</div>` +
    `<div class="side-row">` +
    `<span>Deadline</span>` +
    `<strong>${enc(j.deadline)}</strong>` +
    `</div>${applied ? `<div class="applied-box">✓ You applied for this role<br>${pill(applied.status)}</div>` : j.deadline < today() ? `<div class="applied-box">Applications closed</div>` : req.user?.role === 'student' ? `<a href="/jobs/${j.id}/apply" class="btn btn-primary btn-block">Apply now →</a>` : !req.user ? `<a href="/login?next=${encodeURIComponent('/jobs/' + j.id + '/apply')}" class="btn btn-primary btn-block">Log in to apply →</a>` : `<p class="muted">Only student accounts can apply.</p>`}</aside>` +
    `</div>` +
    `</div>`)));

}
function safeWebsite(s) {

  try {

    let u = new URL(s);

    return ['http:', 'https:'].includes(u.protocol) ? u.href : '#';

  } catch {

    return '#';

  }

}
// Registration and login pages
function registerPage(req, res) {

  send(res, 200, page(req, 'Create an account', (`<section class="auth-bg">` +
    `<div class="container auth-wrap">` +
    `<div class="auth-aside">` +
    `<div class="overline">JOIN INTERNHUB</div>` +
    `<h1>Big careers start with small steps.</h1>` +
    `<p>Make your next move with an account built for internships.</p>` +
    `<div class="auth-quote">✦ Your potential deserves an opportunity.</div>` +
    `</div>` +
    `<div class="card auth-card">` +
    `<h2>Create an account</h2>` +
    `<p>Already have an account? <a href="/login" class="text-link">Log in</a>` +
    `</p>` +
    `<form method="post" action="/register" class="form-grid">${csrf(req)}${field('Full name', 'name', '', 'text', 'required maxlength="80" autocomplete="name"')}${field('Email address', 'email', '', 'email', 'required maxlength="254" autocomplete="email"')}${field('Password (min. 8 characters)', 'password', '', 'password', 'required minlength="8" autocomplete="new-password"')}<label class="field">` +
    `<span>I am joining as</span>` +
    `<select name="role" required>` +
    `<option value="student">Student looking for internships</option>` +
    `<option value="employer">Employer posting internships</option>` +
    `</select>` +
    `</label>` +
    `<p class="form-hint">Use a unique password. Admin accounts are not publicly registrable.</p>` +
    `<button class="btn btn-primary btn-block">Create account →</button>` +
    `</form>` +
    `</div>` +
    `</div>` +
    `</section>`)));

}
function loginPage(req, res) {

  let next = req.query.next || '';

  if (!next.startsWith('/') || next.startsWith('//')) next = '';

  send(res, 200, page(req, 'Log in', (`<section class="auth-bg">` +
    `<div class="container auth-wrap">` +
    `<div class="auth-aside">` +
    `<div class="overline">WELCOME BACK</div>` +
    `<h1>Make your next move.</h1>` +
    `<p>Pick up where you left off. Your opportunities are waiting.</p>` +
    `<div class="auth-quote">✦ Your career journey, all in one place.</div>` +
    `</div>` +
    `<div class="card auth-card">` +
    `<h2>Welcome back</h2>` +
    `<p>New here? <a href="/register" class="text-link">Create an account</a>` +
    `</p>` +
    `<form method="post" action="/login" class="form-grid">${csrf(req)}<input type="hidden" name="next" value="${enc(next)}">${field('Email address', 'email', '', 'email', 'required autocomplete="email"')}${field('Password', 'password', '', 'password', 'required autocomplete="current-password"')}<button class="btn btn-primary btn-block">Log in →</button>` +
    `</form>` +
    `<div class="demo-note">` +
    `<strong>Demo login accounts</strong>` +
    `<div>Student: student@internhub.test</div>` +
    `<div>Employer: employer@internhub.test</div>` +
    `<div>Admin: admin@internhub.test</div>` +
    `<div>All passwords: <code>Demo12345!</code>` +
    `</div>` +
    `</div>` +
    `</div>` +
    `</div>` +
    `</section>`)));

}
// Student pages
function studentDashboard(req, res) {

  const u = req.user, stats = [count('SELECT COUNT(*) n FROM applications WHERE student_id=?', u.id), count("SELECT COUNT(*) n FROM applications WHERE student_id=? AND status='Under Review'", u.id), count("SELECT COUNT(*) n FROM applications WHERE student_id=? AND status='Interview'", u.id)];

  const list = all('SELECT a.*,j.title,e.company FROM applications a JOIN jobs j ON a.job_id=j.id JOIN employers e ON j.employer_id=e.user_id WHERE a.student_id=? ORDER BY a.applied_at DESC,a.id DESC LIMIT 5', u.id);

  send(res, 200, page(req, 'Student dashboard', (`<section class="container section">` +
    `<div class="dashboard-head">` +
    `<div>` +
    `<div class="overline">STUDENT DASHBOARD</div>` +
    `<h1>Welcome back, ${enc(u.name.split(' ')[0])} <span class="wave">✳</span>` +
    `</h1>` +
    `<p>You're making progress. Keep your momentum going.</p>` +
    `</div>` +
    `<a class="btn btn-primary" href="/jobs">Explore internships →</a>` +
    `</div>` +
    `<div class="stat-grid">` +
    `<div class="stat-card">` +
    `<span>Total applications</span>` +
    `<strong>${stats[0]}</strong>` +
    `<small>All opportunities</small>` +
    `</div>` +
    `<div class="stat-card">` +
    `<span>Under review</span>` +
    `<strong>${stats[1]}</strong>` +
    `<small>Being considered</small>` +
    `</div>` +
    `<div class="stat-card">` +
    `<span>Interviews</span>` +
    `<strong>${stats[2]}</strong>` +
    `<small>Next steps ahead</small>` +
    `</div>` +
    `</div>` +
    `<div class="section-head space-top">` +
    `<div>` +
    `<h2>Recent applications</h2>` +
    `<p>Check where things stand.</p>` +
    `</div>` +
    `<a href="/applications" class="text-link">View all →</a>` +
    `</div>${applicationTable(list)}<div class="tip-card">` +
    `<div>` +
    `<h3>Make your profile stand out</h3>` +
    `<p>Add your program, skills, and a short introduction.</p>` +
    `</div>` +
    `<a class="btn btn-outline" href="/profile">Edit profile →</a>` +
    `</div>` +
    `</section>`)));

}
function applicationTable(rows) {

  return rows.length ? (`<div class="table-wrap card">` +
    `<table>` +
    `<thead>` +
    `<tr>` +
    `<th>Internship</th>` +
    `<th>Applied</th>` +
    `<th>Status</th>` +
    `<th>Action</th>` +
    `</tr>` +
    `</thead>` +
    `<tbody>${rows.map(a => (`<tr>` +
      `<td>` +
      `<strong>${enc(a.title)}</strong>` +
      `<br>` +
      `<span class="muted">${enc(a.company)}</span>` +
      `</td>` +
      `<td>${enc(a.applied_at.slice(0, 10))}</td>` +
      `<td>${pill(a.status)}</td>` +
      `<td>` +
      `<a class="text-link" href="/jobs/${a.job_id}">View role →</a>` +
      `</td>` +
      `</tr>`)).join('')}</tbody>` +
    `</table>` +
    `</div>`) : (`<div class="empty-state">` +
      `<h3>No applications yet</h3>` +
      `<p>Start by exploring internships that match your interests.</p>` +
      `<a class="btn btn-primary" href="/jobs">Browse internships →</a>` +
      `</div>`);

}
function applications(req, res) {

  const a = all('SELECT a.*,j.title,e.company FROM applications a JOIN jobs j ON a.job_id=j.id JOIN employers e ON j.employer_id=e.user_id WHERE a.student_id=? ORDER BY a.applied_at DESC,a.id DESC', req.user.id);

  send(res, 200, page(req, 'My applications', (`<section class="container section">` +
    `<div class="dashboard-head">` +
    `<div>` +
    `<div class="overline">YOUR JOURNEY</div>` +
    `<h1>My applications</h1>` +
    `<p>Keep track of every step you've taken.</p>` +
    `</div>` +
    `<a class="btn btn-primary" href="/jobs">Find more roles →</a>` +
    `</div>${applicationTable(a)}</section>`)));

}
function profile(req, res) {

  const p = one('SELECT * FROM profiles WHERE user_id=?', req.user.id) || {};

  send(res, 200, page(req, 'My profile', (`<section class="container section narrow">` +
    `<div class="overline">PERSONAL DETAILS</div>` +
    `<h1>My profile</h1>` +
    `<p class="lead">Help employers learn more about you.</p>` +
    `<form method="post" action="/profile" class="card form-card form-grid">${csrf(req)}${field('Name', 'name', req.user.name, 'text', 'required maxlength="80"')}${field('Program of study', 'program', p.program, 'text', 'maxlength="120" placeholder="e.g. Software Engineering"')}${field('Year of study', 'year', p.year, 'text', 'maxlength="30" placeholder="e.g. 3"')}${field('Skills (comma-separated)', 'skills', p.skills, 'text', 'maxlength="300"')}${textarea('About me', 'bio', p.bio, 'rows="5" maxlength="1000"')}<button class="btn btn-primary">Save profile →</button>` +
    `</form>` +
    `</section>`)));

}
function applyPage(req, res, id) {

  let j = one(`SELECT j.*,e.company FROM jobs j JOIN employers e ON e.user_id=j.employer_id WHERE j.id=?`, id);

  if (!j) return fail(req, res, 'Internship not found.', 404);

  if (j.deadline < today()) return fail(req, res, 'The application deadline has passed.');

  if (one('SELECT 1 FROM applications WHERE job_id=? AND student_id=?', id, req.user.id)) return redirect(res, '/applications?notice=' + encodeURIComponent('You have already applied for that role.'));

  send(res, 200, page(req, 'Apply for ' + j.title, (`<section class="container section narrow">` +
    `<a class="back-link" href="/jobs/${j.id}">← Job details</a>` +
    `<div class="overline">YOUR NEXT STEP</div>` +
    `<h1>Apply for ${enc(j.title)}</h1>` +
    `<p class="lead">${enc(j.company)} · ${enc(j.location)}</p>` +
    `<form class="card form-card form-grid" action="/jobs/${j.id}/apply" method="post">${csrf(req)}<div class="profile-snapshot">` +
    `<strong>Applying as ${enc(req.user.name)}</strong>` +
    `<span>${enc(req.user.email)}</span>` +
    `</div>${textarea('A short message to the employer', 'message', '', 'rows="7" maxlength="2000" required placeholder="Introduce yourself, highlight your relevant skills, and explain your interest in the role."')}<p class="form-hint">This student project stores your application message. It does not email external employers.</p>` +
    `<button class="btn btn-primary">Submit application →</button>` +
    `</form>` +
    `</section>`)));

}
// Employer pages
function employerDashboard(req, res) {

  const id = req.user.id;

  let totals = [count('SELECT COUNT(*) n FROM jobs WHERE employer_id=?', id), count('SELECT COUNT(*) n FROM applications a JOIN jobs j ON j.id=a.job_id WHERE j.employer_id=?', id), count("SELECT COUNT(*) n FROM applications a JOIN jobs j ON j.id=a.job_id WHERE j.employer_id=? AND a.status='Interview'", id)];

  let list = all('SELECT j.*, (SELECT COUNT(*) FROM applications a WHERE a.job_id=j.id) AS applicants FROM jobs j WHERE employer_id=? ORDER BY j.id DESC LIMIT 5', id);

  const employer = one('SELECT * FROM employers WHERE user_id=?', id);

  send(res, 200, page(req, 'Employer dashboard', (`<section class="container section">` +
    `<div class="dashboard-head">` +
    `<div>` +
    `<div class="overline">EMPLOYER DASHBOARD</div>` +
    `<h1>Welcome, ${enc(employer?.company || req.user.name)}</h1>` +
    `<p>Manage internships and discover emerging talent.</p>` +
    `</div>` +
    `<a href="/employer/jobs/new" class="btn btn-primary">+ Post an internship</a>` +
    `</div>` +
    `<div class="stat-grid">` +
    `<div class="stat-card">` +
    `<span>Your job postings</span>` +
    `<strong>${totals[0]}</strong>` +
    `<small>Opportunities created</small>` +
    `</div>` +
    `<div class="stat-card">` +
    `<span>Total applications</span>` +
    `<strong>${totals[1]}</strong>` +
    `<small>From students</small>` +
    `</div>` +
    `<div class="stat-card">` +
    `<span>Interviews</span>` +
    `<strong>${totals[2]}</strong>` +
    `<small>Students progressing</small>` +
    `</div>` +
    `</div>` +
    `<div class="section-head space-top">` +
    `<div>` +
    `<h2>Your recent postings</h2>` +
    `<p>View applicants and manage open roles.</p>` +
    `</div>` +
    `<a class="text-link" href="/employer/jobs">Manage all →</a>` +
    `</div>${employerTable(list, req)}</section>`)));

}
function employerTable(rows, req) {

  return rows.length ? (`<div class="table-wrap card">` +
    `<table>` +
    `<thead>` +
    `<tr>` +
    `<th>Internship</th>` +
    `<th>Deadline</th>` +
    `<th>Applicants</th>` +
    `<th>Actions</th>` +
    `</tr>` +
    `</thead>` +
    `<tbody>${rows.map(j => (`<tr>` +
      `<td>` +
      `<strong>${enc(j.title)}</strong>` +
      `<br>` +
      `<span class="muted">${enc(j.location)} · ${enc(j.arrangement)}</span>` +
      `</td>` +
      `<td>${enc(j.deadline)}</td>` +
      `<td>${j.applicants}</td>` +
      `<td class="actions">` +
      `<a class="text-link" href="/employer/jobs/${j.id}/applicants">Applicants</a>` +
      `<a class="text-link" href="/employer/jobs/${j.id}/edit">Edit</a>` +
      `<form method="post" action="/employer/jobs/${j.id}/delete" class="inline" data-confirm="Delete this internship and its applications?">${csrf(req)}<button class="link-danger">Delete</button>` +
      `</form>` +
      `</td>` +
      `</tr>`)).join('')}</tbody>` +
    `</table>` +
    `</div>`) : (`<div class="empty-state">` +
      `<h3>No internships posted yet</h3>` +
      `<p>Create your first internship to begin receiving applications.</p>` +
      `<a class="btn btn-primary" href="/employer/jobs/new">Post a role →</a>` +
      `</div>`);

}
function employerJobs(req, res) {

  let rows = all('SELECT j.*, (SELECT COUNT(*) FROM applications a WHERE a.job_id=j.id) applicants FROM jobs j WHERE j.employer_id=? ORDER BY j.id DESC', req.user.id);

  send(res, 200, page(req, 'My postings', (`<section class="container section">` +
    `<div class="dashboard-head">` +
    `<div>` +
    `<div class="overline">MANAGE OPPORTUNITIES</div>` +
    `<h1>My job postings</h1>` +
    `<p>Edit positions, review candidates, and keep your listings current.</p>` +
    `</div>` +
    `<a class="btn btn-primary" href="/employer/jobs/new">+ New internship</a>` +
    `</div>${employerTable(rows, req)}</section>`)));

}
function jobForm(req, res, job = null) {

  const editing = !!job;

  send(res, 200, page(req, editing ? 'Edit internship' : 'Post internship', (`<section class="container section narrow">` +
    `<a class="back-link" href="/employer/jobs">← My postings</a>` +
    `<div class="overline">EMPLOYER TOOLS</div>` +
    `<h1>${editing ? 'Edit internship' : 'Post a new internship'}</h1>` +
    `<p class="lead">Connect with students who are ready to learn and contribute.</p>` +
    `<form class="card form-card form-grid" method="post" action="${editing ? '/employer/jobs/' + job.id + '/edit' : '/employer/jobs/new'}">${csrf(req)}${field('Job title', 'title', job?.title, 'text', 'required maxlength="120"')}${field('Location', 'location', job?.location, 'text', 'required maxlength="120"')}${select('Work arrangement', 'arrangement', ['Remote', 'Hybrid', 'On-site'], job?.arrangement || 'Hybrid')}${field('Internship term', 'term', job?.term, 'text', 'required maxlength="80" placeholder="Summer 2027"')}${field('Compensation (optional)', 'pay', job?.pay, 'text', 'maxlength="80" placeholder="$25/hour"')}${field('Application deadline', 'deadline', job?.deadline || '', 'date', 'required')}${textarea('Job description', 'description', job?.description, 'required rows="6" maxlength="4000"')}${textarea('Requirements / skills', 'requirements', job?.requirements, 'rows="4" maxlength="2000"')}<button class="btn btn-primary">${editing ? 'Save changes' : 'Publish internship'} →</button>` +
    `</form>` +
    `</section>`)));

}
function applicantPage(req, res, id) {

  const j = one('SELECT * FROM jobs WHERE id=? AND employer_id=?', id, req.user.id);

  if (!j) return fail(req, res, 'Job not found or not owned by your account.', 404);

  const applicants = all('SELECT a.*,u.name,u.email,p.program,p.skills FROM applications a JOIN users u ON u.id=a.student_id LEFT JOIN profiles p ON p.user_id=u.id WHERE a.job_id=? ORDER BY a.applied_at DESC', id);

  send(res, 200, page(req, 'Applicants', (`<section class="container section">` +
    `<a class="back-link" href="/employer/jobs">← My postings</a>` +
    `<div class="overline">APPLICANT MANAGEMENT</div>` +
    `<h1>${enc(j.title)}</h1>` +
    `<p class="lead">${applicants.length} applicant${applicants.length === 1 ? '' : 's'} for this opportunity</p>` +
    `<div class="applicant-grid">${applicants.length ? applicants.map(a => (`<article class="card applicant-card">` +
      `<div class="applicant-header">` +
      `<span class="avatar">${enc(a.name[0])}</span>` +
      `<div>` +
      `<h3>${enc(a.name)}</h3>` +
      `<div class="muted">${enc(a.email)}</div>` +
      `</div>` +
      `</div>` +
      `<div class="applicant-info">` +
      `<span>Program: ${enc(a.program || 'Not specified')}</span>` +
      `<span>Skills: ${enc(a.skills || 'Not specified')}</span>` +
      `</div>` +
      `<div class="application-message">` +
      `<strong>Application message</strong>` +
      `<p class="preline">${enc(a.message)}</p>` +
      `</div>` +
      `<form method="post" action="/employer/applications/${a.id}/status" class="status-form">${csrf(req)}<input type="hidden" name="return_job" value="${id}">${select('Application status', 'status', ['Submitted', 'Under Review', 'Interview', 'Accepted', 'Rejected'], a.status)}<button class="btn btn-dark btn-sm">Save status</button>` +
      `</form>` +
      `</article>`)).join('') : (`<div class="empty-state">` +
        `<h3>No applications yet</h3>` +
        `<p>Applicants will appear here once students apply.</p>` +
        `</div>`)}</div>` +
    `</section>`)));

}
// Administration pages
function adminDashboard(req, res) {

  const nums = [count('SELECT COUNT(*) n FROM users WHERE role=\'student\''), count('SELECT COUNT(*) n FROM users WHERE role=\'employer\''), count('SELECT COUNT(*) n FROM jobs'), count('SELECT COUNT(*) n FROM applications')];

  send(res, 200, page(req, 'Admin dashboard', (`<section class="container section">` +
    `<div class="overline">SITE ADMINISTRATION</div>` +
    `<h1>Admin dashboard</h1>` +
    `<p class="lead">Manage users and moderate internship postings.</p>` +
    `<div class="stat-grid four">${['Students', 'Employers', 'Job listings', 'Applications'].map((n, i) => (`<div class="stat-card">` +
      `<span>${n}</span>` +
      `<strong>${nums[i]}</strong>` +
      `<small>In the system</small>` +
      `</div>`)).join('')}</div>` +
    `<div class="admin-tiles">` +
    `<a class="card admin-tile" href="/admin/users">` +
    `<h2>Manage users →</h2>` +
    `<p>View and remove users as needed.</p>` +
    `</a>` +
    `<a class="card admin-tile" href="/admin/jobs">` +
    `<h2>Moderate job listings →</h2>` +
    `<p>Review and remove inappropriate content.</p>` +
    `</a>` +
    `</div>` +
    `</section>`)));

}
function adminUsers(req, res) {

  const users = all('SELECT u.*,COALESCE(e.company,\'\') company FROM users u LEFT JOIN employers e ON e.user_id=u.id ORDER BY u.created_at DESC,u.id DESC');

  send(res, 200, page(req, 'Manage users', (`<section class="container section">` +
    `<div class="overline">ADMINISTRATION</div>` +
    `<h1>Manage users</h1>` +
    `<div class="table-wrap card">` +
    `<table>` +
    `<thead>` +
    `<tr>` +
    `<th>Name</th>` +
    `<th>Email</th>` +
    `<th>Role</th>` +
    `<th>Action</th>` +
    `</tr>` +
    `</thead>` +
    `<tbody>${users.map(u => (`<tr>` +
      `<td>` +
      `<strong>${enc(u.name)}</strong>${u.company ? (`<br>` +
        `<span class="muted">${enc(u.company)}</span>`) : ''}</td>` +
      `<td>${enc(u.email)}</td>` +
      `<td>${pill(u.role)}</td>` +
      `<td>${u.id === req.user.id ? '<span class="muted">Current account</span>' : (`<form class="inline" method="post" action="/admin/users/${u.id}/delete" data-confirm="Delete this account and all associated data?">${csrf(req)}<button class="link-danger">Remove</button>` +
        `</form>`)}</td>` +
      `</tr>`)).join('')}</tbody>` +
    `</table>` +
    `</div>` +
    `</section>`)));

}
function adminJobs(req, res) {

  const jobs = all('SELECT j.*,e.company FROM jobs j JOIN employers e ON e.user_id=j.employer_id ORDER BY j.id DESC');

  send(res, 200, page(req, 'Moderate jobs', (`<section class="container section">` +
    `<div class="overline">ADMINISTRATION</div>` +
    `<h1>Moderate job postings</h1>` +
    `<div class="table-wrap card">` +
    `<table>` +
    `<thead>` +
    `<tr>` +
    `<th>Job</th>` +
    `<th>Company</th>` +
    `<th>Deadline</th>` +
    `<th>Action</th>` +
    `</tr>` +
    `</thead>` +
    `<tbody>${jobs.map(j => (`<tr>` +
      `<td>` +
      `<a class="text-link" href="/jobs/${j.id}">${enc(j.title)}</a>` +
      `</td>` +
      `<td>${enc(j.company)}</td>` +
      `<td>${enc(j.deadline)}</td>` +
      `<td>` +
      `<form class="inline" method="post" action="/admin/jobs/${j.id}/delete" data-confirm="Remove this job and all its applications?">${csrf(req)}<button class="link-danger">Remove</button>` +
      `</form>` +
      `</td>` +
      `</tr>`)).join('')}</tbody>` +
    `</table>` +
    `</div>` +
    `</section>`)));

}

// Cookies, sessions and form handling
function parseCookies(s = '') {

  const c = {};

  for (const p of s.split(';')) {

    const idx = p.indexOf('=');

    if (idx > 0) c[p.slice(0, idx).trim()] = p.slice(idx + 1).trim();

  }

  return c;

}
function newSession(res, id) {

  const token = crypto.randomBytes(32).toString('hex'), csrf = crypto.randomBytes(24).toString('hex'), digest = crypto.createHash('sha256').update(token).digest('hex');

  run('INSERT INTO sessions (token_hash,user_id,csrf,expires) VALUES (?,?,?,?)', digest, id, csrf, Date.now() + 86400000);

  res.setHeader('Set-Cookie', `internhub_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`);

}
function guestCsrf(req, res) {

  let cookies = parseCookies(req.headers.cookie), token = cookies.internhub_guest;

  if (!token || !/^[a-f0-9]{48}$/.test(token)) {

    token = crypto.randomBytes(24).toString('hex');

    res.setHeader('Set-Cookie', `internhub_guest=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`);

  }

  req.guestCsrf = token;

}
function authenticate(req, res) {

  let cookies = parseCookies(req.headers.cookie), token = cookies.internhub_session;

  if (token && /^[a-f0-9]{64}$/.test(token)) {

    let digest = crypto.createHash('sha256').update(token).digest('hex'), user = one('SELECT u.id,u.name,u.email,u.role,s.csrf FROM sessions s JOIN users u ON s.user_id=u.id WHERE s.token_hash=? AND s.expires>?', digest, Date.now());

    if (user) {

      req.user = user;

      req.tokenHash = digest;

      return;

    }

  }

  guestCsrf(req, res);

}
async function readForm(req) {

  return new Promise((resolve, reject) => {

    let s = '', size = 0;

    req.on('data', ch => {

      size += ch.length;

      if (size > 100_000) {

        reject(new Error('Form exceeds the size limit.'));

        req.destroy();

        return;

      }

      s += ch;

    });

    req.on('end', () => {

      let obj = Object.fromEntries(new URLSearchParams(s));

      resolve(obj);

    });

    req.on('error', reject);

  });

}
function checkedCsrf(req, body) {

  return typeof body.csrf === 'string' && body.csrf === (req.user?.csrf || req.guestCsrf);

}
// POST request handlers
function post(req, res, form) {

  const p = req.pathname;

  if (p === '/login') {

    const u = one('SELECT * FROM users WHERE email=?', String(form.email || '').trim().toLowerCase());

    if (!u || !verifyPassword(String(form.password || ''), u.password_hash)) return fail(req, res, 'Email or password is incorrect.', 401);

    newSession(res, u.id);

    const next = String(form.next || '');

    return redirect(res, next.startsWith('/') && !next.startsWith('//') ? next : ('/' + (u.role === 'student' ? 'student' : u.role)) + '?notice=' + encodeURIComponent('Welcome back!'));

  }

  if (p === '/register') {

    const name = String(form.name || '').trim(), email = String(form.email || '').trim().toLowerCase(), pass = String(form.password || ''), role = String(form.role || '');

    if (name.length < 2 || name.length > 80 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || pass.length < 8 || !['student', 'employer'].includes(role)) return fail(req, res, 'Please provide a valid name, email, password (8+ characters), and account type.');

    if (one('SELECT 1 FROM users WHERE email=?', email)) return fail(req, res, 'That email is already registered. Try logging in instead.');

    const id = createUser(name, email, pass, role);

    if (role === 'student') run('INSERT INTO profiles (user_id) VALUES (?)', id); else run('INSERT INTO employers (user_id,company) VALUES (?,?)', id, name + ' Company');

    newSession(res, id);

    return redirect(res, '/' + (role === 'student' ? 'student' : 'employer') + '?notice=' + encodeURIComponent('Account created successfully.'));

  }

  if (p === '/logout') {

    if (req.tokenHash) run('DELETE FROM sessions WHERE token_hash=?', req.tokenHash);

    res.setHeader('Set-Cookie', 'internhub_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');

    return redirect(res, '/?notice=' + encodeURIComponent('You have logged out.'));

  }

  if (p === '/profile') {

    if (!must(req, res, 'student')) return;

    const name = String(form.name || '').trim();

    if (name.length < 2 || name.length > 80) return fail(req, res, 'Name must be between 2 and 80 characters.');

    for (const [key, limit] of [['program', 120], ['year', 30], ['skills', 300], ['bio', 1000]]) if (String(form[key] || '').length > limit) return fail(req, res, `${key} is too long.`);

    run('UPDATE users SET name=? WHERE id=?', name, req.user.id);

    run('INSERT INTO profiles (user_id,program,year,skills,bio) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET program=excluded.program,year=excluded.year,skills=excluded.skills,bio=excluded.bio', req.user.id, form.program || '', form.year || '', form.skills || '', form.bio || '');

    return redirect(res, '/profile?notice=' + encodeURIComponent('Profile saved.'));

  }

  let m = p.match(/^\/jobs\/(\d+)\/apply$/);

  if (m) {

    if (!must(req, res, 'student')) return;

    const j = one('SELECT * FROM jobs WHERE id=?', +m[1]);

    if (!j || j.deadline < today()) return fail(req, res, 'This internship is not open for applications.');

    const msg = String(form.message || '').trim();

    if (!msg || msg.length > 2000) return fail(req, res, 'Application message must be between 1 and 2000 characters.');

    if (one('SELECT 1 FROM applications WHERE job_id=? AND student_id=?', j.id, req.user.id)) return fail(req, res, 'You have already applied for this position.');

    run('INSERT INTO applications (job_id,student_id,message) VALUES (?,?,?)', j.id, req.user.id, msg);

    return redirect(res, '/applications?notice=' + encodeURIComponent('Application submitted successfully!'));

  }

  if (p === '/employer/jobs/new' || (m = p.match(/^\/employer\/jobs\/(\d+)\/edit$/))) {

    if (!must(req, res, 'employer')) return;

    const editing = p !== '/employer/jobs/new', old = editing ? one('SELECT * FROM jobs WHERE id=? AND employer_id=?', +m[1], req.user.id) : null;

    if (editing && !old) return fail(req, res, 'Job not found or not owned by your account.', 404);

    let { title, location, arrangement, term, pay, description, requirements, deadline } = form;

    title = String(title || '').trim();

    location = String(location || '').trim();

    term = String(term || '').trim();

    pay = String(pay || '').trim();

    description = String(description || '').trim();

    requirements = String(requirements || '').trim();

    deadline = String(deadline || '').trim();

    if (!title || title.length > 120 || !location || location.length > 120 || !['Remote', 'Hybrid', 'On-site'].includes(arrangement) || !term || term.length > 80 || pay.length > 80 || !description || description.length > 4000 || requirements.length > 2000 || !/^(\d{4})-(\d{2})-(\d{2})$/.test(deadline) || Number.isNaN(Date.parse(deadline)) || deadline < today()) return fail(req, res, 'Please provide valid job details and a future deadline.');

    const values = [title, location, arrangement, term, pay, description, requirements, deadline];

    if (editing) run('UPDATE jobs SET title=?,location=?,arrangement=?,term=?,pay=?,description=?,requirements=?,deadline=? WHERE id=? AND employer_id=?', ...values, old.id, req.user.id); else run('INSERT INTO jobs (title,location,arrangement,term,pay,description,requirements,deadline,employer_id) VALUES (?,?,?,?,?,?,?,?,?)', ...values, req.user.id);

    return redirect(res, '/employer/jobs?notice=' + encodeURIComponent(editing ? 'Internship updated.' : 'Internship published.'));

  }

  if ((m = p.match(/^\/employer\/jobs\/(\d+)\/delete$/))) {

    if (!must(req, res, 'employer')) return;

    run('DELETE FROM jobs WHERE id=? AND employer_id=?', +m[1], req.user.id);

    return redirect(res, '/employer/jobs?notice=' + encodeURIComponent('Internship deleted.'));

  }

  if ((m = p.match(/^\/employer\/applications\/(\d+)\/status$/))) {

    if (!must(req, res, 'employer')) return;

    const status = String(form.status || '');

    if (!['Submitted', 'Under Review', 'Interview', 'Accepted', 'Rejected'].includes(status)) return fail(req, res, 'Invalid status.');

    const a = one('SELECT a.id,j.id AS job_id FROM applications a JOIN jobs j ON j.id=a.job_id WHERE a.id=? AND j.employer_id=?', +m[1], req.user.id);

    if (!a) return fail(req, res, 'Application not found.', 404);

    run('UPDATE applications SET status=? WHERE id=?', status, a.id);

    return redirect(res, `/employer/jobs/${a.job_id}/applicants?notice=` + encodeURIComponent('Application status updated.'));

  }

  if ((m = p.match(/^\/admin\/users\/(\d+)\/delete$/))) {

    if (!must(req, res, 'admin')) return;

    if (+m[1] === req.user.id) return fail(req, res, 'You cannot delete your own admin account.');

    run('DELETE FROM users WHERE id=?', +m[1]);

    return redirect(res, '/admin/users?notice=' + encodeURIComponent('User removed.'));

  }

  if ((m = p.match(/^\/admin\/jobs\/(\d+)\/delete$/))) {

    if (!must(req, res, 'admin')) return;

    run('DELETE FROM jobs WHERE id=?', +m[1]);

    return redirect(res, '/admin/jobs?notice=' + encodeURIComponent('Job removed.'));

  }

  fail(req, res, 'Unknown action.', 404);

}
// GET request routing
function get(req, res) {

  let p = req.pathname, m;

  if (p === '/') return home(req, res);

  if (p === '/jobs') return jobs(req, res);

  if ((m = p.match(/^\/jobs\/(\d+)$/))) return detail(req, res, +m[1]);

  if (p === '/register') return req.user ? redirect(res, '/' + (req.user.role === 'student' ? 'student' : req.user.role)) : registerPage(req, res);

  if (p === '/login') return req.user ? redirect(res, '/' + (req.user.role === 'student' ? 'student' : req.user.role)) : loginPage(req, res);

  if (p === '/student') {

    if (must(req, res, 'student')) studentDashboard(req, res);

    return;

  }

  if (p === '/applications') {

    if (must(req, res, 'student')) applications(req, res);

    return;

  }

  if (p === '/profile') {

    if (must(req, res, 'student')) profile(req, res);

    return;

  }

  if ((m = p.match(/^\/jobs\/(\d+)\/apply$/))) {

    if (must(req, res, 'student')) applyPage(req, res, +m[1]);

    return;

  }

  if (p === '/employer') {

    if (must(req, res, 'employer')) employerDashboard(req, res);

    return;

  }

  if (p === '/employer/jobs') {

    if (must(req, res, 'employer')) employerJobs(req, res);

    return;

  }

  if (p === '/employer/jobs/new') {

    if (must(req, res, 'employer')) jobForm(req, res);

    return;

  }

  if ((m = p.match(/^\/employer\/jobs\/(\d+)\/edit$/))) {

    if (!must(req, res, 'employer')) return;

    const j = one('SELECT * FROM jobs WHERE id=? AND employer_id=?', +m[1], req.user.id);

    return j ? jobForm(req, res, j) : fail(req, res, 'Job not found.', 404);

  }

  if ((m = p.match(/^\/employer\/jobs\/(\d+)\/applicants$/))) {

    if (must(req, res, 'employer')) applicantPage(req, res, +m[1]);

    return;

  }

  if (p === '/admin') {

    if (must(req, res, 'admin')) adminDashboard(req, res);

    return;

  }

  if (p === '/admin/users') {

    if (must(req, res, 'admin')) adminUsers(req, res);

    return;

  }

  if (p === '/admin/jobs') {

    if (must(req, res, 'admin')) adminJobs(req, res);

    return;

  }

  return fail(req, res, 'Page not found.', 404);

}
// HTTP server
const server = http.createServer(async (req, res) => {

  try {
    if (req.url === '/logo.png') {
    res.writeHead(200, {
        'Content-Type': 'image/png'
    });
    return res.end(
        fs.readFileSync(path.join(__dirname, 'public', 'logo.png'))
    );
}
    if (req.url === '/toronto-map.png') {
      res.writeHead(200, {
        'Content-Type': 'image/png'
      });
      return res.end(
        fs.readFileSync(path.join(__dirname, 'public', 'toronto-map.png'))
      );
    }
    if (req.url === '/styles.css') {

      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });

      return res.end(styles);

    }

    if (req.url === '/app.js') {

      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });

      return res.end(fs.readFileSync(path.join(__dirname, 'public', 'app.js')));

    }

    if (req.url === '/favicon.ico') {

      res.writeHead(204);

      return res.end();

    }

    const parsed = new URL(req.url, 'http://localhost');

    req.pathname = parsed.pathname.replace(/\/$/, '') || '/';

    req.query = Object.fromEntries(parsed.searchParams);

    authenticate(req, res);

    if (req.method === 'GET') return get(req, res);

    if (req.method === 'POST') {

      const form = await readForm(req);

      if (!checkedCsrf(req, form)) return fail(req, res, 'Form security check failed. Please refresh and try again.', 403);

      return post(req, res, form);

    }

    res.setHeader('Allow', 'GET, POST');

    fail(req, res, 'Method not allowed.', 405);

  } catch (err) {

    console.error(err);

    try {

      fail(req, res, 'An unexpected server error occurred.', 500);

    } catch {

      res.end();

    }

  }

});
server.listen(PORT, () => console.log(`InternHub ready at http://localhost:${PORT}`));
