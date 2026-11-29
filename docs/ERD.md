# InternHub database model

```mermaid
erDiagram
  USERS ||--o| PROFILES : has
  USERS ||--o| EMPLOYERS : owns
  USERS ||--o{ SESSIONS : opens
  USERS ||--o{ APPLICATIONS : submits
  EMPLOYERS ||--o{ JOBS : publishes
  JOBS ||--o{ APPLICATIONS : receives
  USERS {
    int id PK
    string name
    string email UK
    string password_hash
    string role
  }
  PROFILES {
    int user_id PK,FK
    string program
    string year
    string skills
    string bio
  }
  EMPLOYERS {
    int user_id PK,FK
    string company
    string website
    string description
  }
  JOBS {
    int id PK
    int employer_id FK
    string title
    string location
    string arrangement
    string term
    string pay
    string description
    string requirements
    date deadline
  }
  APPLICATIONS {
    int id PK
    int job_id FK
    int student_id FK
    string message
    string status
    datetime applied_at
  }
  SESSIONS {
    string token_hash PK
    int user_id FK
    string csrf
    int expires
  }
```

`applications` has a UNIQUE constraint on (`job_id`, `student_id`) to prevent applying twice. The employer row is linked to its authenticated user through `employers.user_id`; only that user can edit its jobs or review applicants. The administrator is a `users` account with the `admin` role. Foreign keys enforce cascading deletes. Sessions are stored as hashes, not raw cookie tokens.
