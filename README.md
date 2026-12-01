# InternHub — Student Internship & Application Portal

**SOFE 2800U — Web Programming | Final Group Project | Ontario Tech University**

## Team Members

- Farhad Alokozai - 101011826
- Muhammad Ayyan Abbas Naqvi - 101021328
- Chris Binu Abraham - 101019803
- Ivan Arudpiragasam - 101011012

## Project Goals

InternHub is a full-stack internship job board designed to help university students discover internship opportunities, submit applications and track their progress in one place. Employers can advertise internships and manage applicants, while administrators can moderate accounts and listings. The project applies web programming concepts through a responsive interface, role-based authentication and persistent database storage.

## Project Achievements

| User role | Implemented features |
| --- | --- |
| Guest | Browse internships, search and filter listings, view job details, register and log in. |
| Student | Edit a profile, submit applications and track application statuses. |
| Employer | Create, edit and delete internship postings, review applicants and update application statuses. |
| Administrator | View system statistics, manage users and moderate job listings. |

The application supports database-backed CRUD (create, read, update and delete) operations. Students and employers share the same application records, so employer status updates are reflected in the student dashboard. The interface adapts to different screen sizes.

## Tools and Technologies

| Technology | Purpose |
| --- | --- |
| HTML5 | Page structure, forms, navigation and tables. |
| CSS3 | Styling, responsive layouts and visual feedback. |
| JavaScript | Client-side deletion confirmation and server-side application logic. |
| Node.js | HTTP server, routing, server-rendered pages, authentication and form processing. |
| SQLite | Persistent relational database using the built-in `node:sqlite` module. |
| Visual Studio Code | Local development and execution. |

The database contains six tables: users, profiles, employers, jobs, applications and sessions. Foreign keys maintain relationships between records. Prepared SQL statements, salted password hashing, session cookies, server-side validation, HTML escaping, CSRF tokens and role/ownership checks provide basic security.

## Development Challenges and Solutions

- **Role-based access:** Students, employers and administrators require different permissions. Server-side authorization and ownership checks restrict access to the appropriate resources.
- **Application status consistency:** Student and employer dashboards must display consistent information. A shared applications table and relational queries ensure that both views use the same records.
- **Duplicate applications and invalid input:** Database uniqueness constraints and server-side validation prevent repeated applications and reject invalid form submissions.
- **Responsive design:** CSS layouts and media queries allow the interface to adapt to narrower screens while keeping forms and navigation usable.

## Running the Project

1. Install [Node.js](https://nodejs.org/) version 22.13 or newer (Node.js 24 LTS is suitable).
2. Clone or download this repository and open its root folder in Visual Studio Code.
3. Run the following in the terminal:

   ```bash
   node server.js
   ```

4. Open http://localhost:3000 in your browser. Stop the server with Ctrl+C.

No external npm packages are required. The SQLite database is created automatically on first launch.

### Demo Accounts

All accounts use the demonstration password `Demo12345!`.

| Role | Email |
| --- | --- |
| Student | `student@internhub.test` |
| Employer | `employer@internhub.test` |
| Administrator | `admin@internhub.test` |

## Project Structure

```text
InternHub/
├── server.js          # HTTP server, routes, authentication and database
├── public/
│   ├── styles.css     # Responsive styling
│   └── app.js         # Client-side confirmations
├── docs/
│   └── ERD.md         # Database relationships
├── .gitignore
└── README.md
```
## Testing and Evaluation

The application was tested locally using HTTP requests to verify its main functionalities.

| Test | Result |
| --- | --- |
| Student, employer and administrator login | Pass |
| Unauthorized access prevention | Pass |
| Internship browsing and searching | Pass |
| Student application submission | Pass |
| Employer application status updates | Pass |
| Creating, editing and deleting job postings | Pass |
| Student profile management | Pass |
| CSRF protection | Pass |

The reported functional tests were completed successfully on November 20, 2026.
## Conclusion and Limitations

InternHub demonstrates a complete local internship application workflow, from finding an opportunity to employer review and student status tracking. It is an educational prototype using fictional listings and demo accounts, not a live recruitment service. Future improvements could include résumé uploads, email notifications, verified employers and production deployment security.
