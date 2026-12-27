## 📋 **Project Summary**

**Ami-Bridge-Live** is a comprehensive **placement preparation and interview practice platform** designed to bridge the gap between campus and corporate. It's built with a **full-stack web application** combining a **Node.js/Express backend** with **HTML5 + JavaScript frontend**, deployed on Vercel.

**Main Purpose:** Enable students to prepare for placements through resume optimization, interview practice, mentorship, and company-based interview simulations.

**Tech Stack:**

- **Backend:** Node.js, Express, PostgreSQL (Neon Serverless DB)
- **Frontend:** HTML5, Tailwind CSS, Chart.js, Vanilla JavaScript
- **AI Integration:** Google Gemini API, Groq SDK for intelligent analysis
- **Deployment:** Vercel (Serverless)
- **Language Composition:** 86.2% HTML, 13.8% JavaScript

---

## 🎯 **Core Features & Functionality**

### **1. User Roles & Authentication**

The platform supports **three distinct user roles**:

- **Students** – Job seekers preparing for placements
- **Mentors** – Industry professionals providing guidance
- **Admins** – Platform administrators managing users and assignments

**Authentication Features:**

- JWT session in an HttpOnly cookie
- Argon2id password hashing (older bcrypt hashes upgrade at next login)
- Public signup creates student accounts only; admins create mentors and admins
- Role-based access control
- Bulk CSV registration for students

---

### **2. Resume Management System**

**Student Features:**

- **Upload Resumes** – PDF/Document upload with validation
- **Resume Storage** – Multiple resume versions can be stored
- **View Resumes** – Download and preview stored resumes
- **AI Analysis** – Automatic resume parsing and content analysis
- **Delete Resumes** – Remove outdated versions

**AI-Powered Capabilities:**

- **Resume Validation** – Uses Google Gemini API to confirm uploaded documents are actual resumes
- **OCR Processing** – Extracts text from scanned PDFs using Gemini vision capabilities
- **Resume Scoring** – Analyzes resume quality, structure, and content
- **AI Feedback** – Provides personalized improvement suggestions
- **Background Job Processing** – Analysis runs from a database queue, so pages never wait for the AI

**Mentor Features:**

- View all assigned students' resumes
- Get AI-powered suggestions for mentoring focus areas
- Access OCR-extracted resume data
- Provide targeted guidance based on resume analysis

**Admin Features:**

- View aggregated resume data across all students
- Access OCR information for all resumes
- Monitor platform-wide resume quality metrics

---

### **3. Interview Preparation Module**

**Core Functionality:**

- **Company Quizzes** – Timed quizzes from a bank of original questions, scored on the server, with explanations afterwards
- **Attempt Tracking** – Record and store interview practice attempts
- **Score Management** – Track total scores and max possible scores
- **Feedback System** – Mentors provide interview-specific feedback
- **Progress Analytics** – Students can track their interview performance over time

**Student Capabilities:**

- Access company-specific interview questions
- Practice and submit interview attempts
- View scores and performance metrics
- Receive mentor feedback
- Track interview history and progress

**Mentor Capabilities:**

- View assigned students
- Provide detailed feedback on interview attempts
- Give general or category-specific feedback (e.g., communication, technical)
- Track student progress

---

### **4. Internship Database**

**Features:**

- Browse available internship opportunities
- Filter by company, field, and requirements
- Track internship status (applied, selected, in-progress)
- View internship details and eligibility criteria
- Mark internship opportunities as completed

---

### **5. Company Management**

**Admin & Mentor Features:**

- Create and manage company profiles
- Upload interview questions for each company
- Track interview statistics

**Student Features:**

- Browse companies
- View associated interview questions
- Practice company-specific interviews

---

### **6. Bulk User Registration**

**Admin Feature:**

- Upload CSV file with user data (name, email, password, optional mentor assignment)
- Automatic account creation
- Mentor-student assignment during bulk import
- Error handling and duplicate detection

**CSV Format:**

```
name,email,password,mentor_email
John Doe,john@yourcollege.edu,Mango-River7!sky,mentor@yourcollege.edu
Jane Smith,jane@yourcollege.edu,Paper#Cloud92kite,
```

---

## 🖥️ **User Interface & Dashboards**

### **Landing Page (index.html)**

- **Modern, animated landing page** with gradient mesh backgrounds
- Smooth scroll animations and reveal effects
- Navigation menu with smooth transitions
- Hero section with compelling calls-to-action
- Feature showcase section
- Role cards for Students, Mentors, and Admins
- Impact statistics section
- "How it Works" timeline
- Testimonial carousel
- Clean authentication modals (Sign Up/Login)

**UI Design Highlights:**

- Custom Tailwind CSS with extended configuration
- Animated gradient text and blobs
- Marquee animations
- Scroll-reveal animations with staggered delays
- Responsive design with mobile support

### **Student Dashboard (student_dashboard.html)**

- **Dark-themed professional dashboard**
- Sidebar navigation with active state indicators
- Sticky header with user profile chip
- Welcome banner with personalized greeting
- Statistics cards showing:
  - Total interviews attempted
  - Resume score
  - Interview feedback count
  - Active internship applications

**Key Sections:**

1. **Resume Management**
   - Upload new resumes
   - View resume list with status badges
   - AI score display
   - Quick actions (view, delete, analyze)

2. **Interview Practice**
   - Company selection
   - Question display interface
   - Attempt history table
   - Score visualization with charts
   - Feedback display

3. **Internship Tracker**
   - Browse available internships
   - Track application status
   - Paid vs. Unpaid internship badges
   - Duration and requirements display

4. **Performance Analytics**
   - Chart.js powered score charts
   - Progress timeline
   - Feedback history

### **Mentor Dashboard (mentor_dashboard.html)**

- Similar dark theme to student dashboard
- Assigned students list
- Resume review interface
- Student performance tracking
- Feedback submission forms
- OCR resume data display
- Interview question management

### **Admin Dashboard (admin_dashboard.html)**

- Comprehensive platform management
- User management table (students, mentors)
- Assignment management (mentor-student pairs)
- Bulk CSV import functionality
- Platform statistics and analytics
- User creation/deletion controls
- Assignment creation/deletion

---

## 🔌 **Backend Architecture**

### **Project Structure:**

```
src/
├── data/
│   └── questions.js (Starting question bank)
├── config/
│   ├── env.js (Environment variables)
│   ├── db.js (PostgreSQL connection)
│   └── migrations.js (Database schema, versioned)
├── controllers/
│   ├── auth.controller.js (Login, signup, JWT)
│   ├── resume.controller.js (Resume CRUD + AI)
│   ├── interview.controller.js (Questions, feedback, assignments)
│   ├── company.controller.js (Company management)
│   └── internship.controller.js (Internship tracking)
├── routes/
│   ├── auth.routes.js
│   ├── resume.routes.js
│   ├── interview.routes.js
│   ├── company.routes.js
│   └── internship.routes.js
├── middlewares/
│   ├── auth.middleware.js (JWT verification)
│   ├── error.middleware.js (Error handling)
│   ├── upload.middleware.js (File upload config)
│   └── rateLimit.middleware.js (API rate limiting)
├── services/
│   ├── resume.service.js (Resume logic)
│   ├── company.service.js (Company logic)
│   └── interview.service.js (Interview logic)
├── models/
│   ├── user.model.js (User queries)
│   ├── resume.model.js (Resume queries)
│   └── interview.model.js (Interview queries)
├── jobs/
│   └── daily.job.js (Clean-up, slow endpoint alerts, waiting analyses)
├── utils/
│   ├── response.js (Standardized API responses)
│   └── logger.js (Logging utility)
└── validators/
    └── (Input validation schemas)
```

### **Key Technologies:**

| Dependency                 | Purpose                       |
| -------------------------- | ----------------------------- |
| `express`                  | Web framework                 |
| `pg`                       | PostgreSQL client             |
| `@neondatabase/serverless` | Serverless DB connection      |
| `@google/generative-ai`    | Gemini AI for resume analysis |
| `groq-sdk`                 | Groq API for text analysis    |
| `bcryptjs`                 | Legacy hash checks            |
| `hash-wasm`                | Argon2id password hashing     |
| `jsonwebtoken`             | JWT authentication            |
| `multer`                   | File upload handling          |
| `pdf-parse`                | PDF text extraction           |
| `csv-parse`                | CSV parsing                   |
| `cors`                     | CORS handling                 |
| `dotenv`                   | Environment variables         |

---

## 🔐 **API Endpoints Structure**

### **Authentication Routes** (`/api/auth`)

- `POST /register` – Student sign-up
- `POST /login`, `POST /logout`
- `POST /verify-email`, `POST /resend-verification`
- `POST /forgot-password`, `POST /reset-password`

### **Resume Routes** (`/api/`)

- `POST /student/:id/resumes` – Upload resume (with rate limit: 5/min)
- `GET /student/:id/resumes` – List student resumes
- `GET /resume/:resumeId/view` – Download resume file
- `DELETE /resume/:resumeId` – Delete resume
- `POST /resume/:resumeId/analyze` – Queue AI analysis, answers 202 (10/min limit)
- `GET /resume/:resumeId/ai-feedback` – Analysis status and result
- `POST /resume/:resumeId/mentor-ai-suggest` – Get mentor AI suggestions (20/min)
- `GET /mentor/:id/resumes-ocr` – Mentor OCR data
- `GET /admin/resumes-ocr` – Admin OCR data

### **Interview Routes** (`/api/`)

- `GET /quizzes` – Every company's quiz and the student's record
- `POST /quizzes/:companyId/start` – Start a quiz, or resume the open one
- `PUT /quiz-sessions/:id` – Save answers
- `POST /quiz-sessions/:id/submit` – Score the quiz
- `GET /attempts/:id/review` – Answers and explanations of a finished quiz
- `GET /questions/:companyId`, `POST /questions`, `PUT` and `DELETE /questions/:id` – Question bank (admin). `shared` as the company means questions for every company
- `GET /student/:id/attempts` – Get student attempts
- `GET /student/:id/feedback` – Get feedback for student
- `POST /feedback` – Save mentor feedback
- `GET /mentor/:id/overview` – A mentor's students, resumes and feedback
- `GET /admin/summary`, `GET /admin/people` – Counts, and names for dropdowns (admin)
- `GET /admin/users` – Users, with `search` and `role` (admin)
- `GET /admin/assignments` – Assignments (admin)
- `POST /admin/assignments` – Create assignment (admin)
- `DELETE /admin/assignments/:id` – Delete assignment (admin)
- `POST /admin/bulk-register` – CSV bulk import (admin)

---

### **System Routes** (`/api/`)

- `GET /health` – 200 when the database and its schema are ready, otherwise 503
- `GET /cron/daily` – Daily job, called by Vercel with `CRON_SECRET`
- `GET /admin/latency` – 95th percentile response time per endpoint (admin)

Users, assignments, internships and analysed resumes come in pages: send `page` and `pageSize` (at most 100) and get `{ items, total, page, pageSize }`. A `POST` with an `Idempotency-Key` header can be repeated safely.

---

## 🎨 **UI/UX Design Details**

### **Design System:**

- **Color Palette:**
  - Primary: #2563EB (Indigo)
  - Accent: #0EA5E9 (Sky)
  - Success: #22C55E (Green)
  - Danger: #EF4444 (Red)
  - Background: #F1F5F9 (Light slate)
  - Dark Background: #020817 (Almost black)

- **Typography:**
  - Display: Space Grotesk (modern, geometric)
  - Body: Inter (clean, readable)
  - Weights: 300, 400, 500, 600, 700, 800, 900

- **Components:**
  - Stat cards with gradient accents
  - Feature cards with hover effects
  - Tables with subtle animations
  - Modal dialogs with backdrop blur
  - Toast notifications
  - Badge system (blue, green, red, amber)
  - Buttons (primary with gradient, secondary)

### **Animations:**

- Fade-in staggered animations (0.04s delays)
- Shimmer loading effect
- Ping animation for notifications
- Hover transform effects (translateY)
- Smooth scroll behavior
- Gradient animation shifts

### **Accessibility:**

- Semantic HTML structure
- ARIA labels in forms
- Keyboard navigation support
- Focus states on inputs
- Sufficient color contrast ratios

---

## 💼 **Workflow Examples**

### **Student Journey:**

1. Sign up on landing page
2. Access student dashboard
3. Upload resume (PDF/DOC)
4. Receive AI analysis and score
5. View improvement suggestions
6. Browse companies and interview questions
7. Practice interviews
8. Submit attempts and get mentor feedback
9. Track progress in analytics

### **Mentor Journey:**

1. Admin assigns students to mentor
2. View assigned students' profiles
3. Review their resumes with OCR data
4. See their interview attempts
5. Provide AI-powered suggestions
6. Send specific feedback
7. Track mentee progress

### **Admin Workflow:**

1. Bulk import students via CSV
2. Assign students to mentors
3. Create company profiles
4. Upload interview questions
5. Monitor platform statistics
6. Manage user accounts
7. Review platform-wide metrics

---

## 🚀 **Key Technical Features**

1. **Background Job Processing** – Resume analysis runs from a queue that several servers can share
2. **Rate Limiting** – API endpoints protected with customizable rate limits
3. **Error Handling** – Centralized error middleware with specific error codes
4. **Input Validation** – CSV and file format validation
5. **AI Integration** – Dual AI service (Gemini for vision, Groq for text)
6. **JWT Security** – Secure token-based authentication
7. **Database Migrations** – Applied once per schema version, on the first request after a deployment
8. **Serverless Ready** – Optimized for Vercel deployment
9. **CORS Enabled** – Cross-origin request support
10. **Response Standardization** – Consistent API response format

---

## 📦 **Deployment**

- **Platform:** Vercel (Serverless)
- **Configuration:** vercel.json set up for Node.js runtime
- **Database:** Neon PostgreSQL (Serverless)
- **Environment Variables Required:**
  - `DATABASE_URL` (PostgreSQL connection string)
  - `GEMINI_API_KEY` (Google AI for resume analysis)
  - `GROQ_API_KEY` (Groq for text analysis)
  - `JWT_SECRET` (Session signing key, 24+ random characters; required in production)
  - `NODE_ENV` (production/development)
  - `PORT` (Optional, defaults to 5000)
- **Email, daily job, cache and tracing settings:** see `.env.example`

### **Running it**

- `npm run dev` starts the site locally. It uses the database in `.env`.
- `npm test` runs the tests against an in-memory database. GitHub runs them on every pull request.
- `npm run backup` saves the whole database to `backups/` and keeps the newest 14. These files hold personal data: never commit or share them.
- `npm run restore -- backups/<file>` restores into the **empty** database in `RESTORE_DATABASE_URL`. It never touches `DATABASE_URL`.

- `npm run build:css` rebuilds `public/tailwind.css`. Run it after using a new Tailwind class in a page.

### **Staging**

Every branch other than `main` gets its own Vercel preview, marked "Test site". Previews use `STAGING_DATABASE_URL` and refuse to start without it, so they can never touch live data. Try a change on the `staging` branch, then merge it into `main`.

### **Watching the site**

- **Admin dashboard > System** lists errors from the server and from visitors' browsers, and has a switch for each feature. A switch works within 10 seconds.
- With `ALERT_EMAIL` set, new server errors are mailed at once (at most one mail per 15 minutes) and browser errors once a day.
- `.github/workflows/uptime.yml` checks `/api/health` every hour, and GitHub mails you if it fails. GitHub pauses scheduled checks after 60 days without a commit; turn them on again under Actions.

### **Who can see what**

The database enforces it as well as the app: queries for a signed-in user run as the `app_user` role, and the policies in `src/migrations/004-baseline.js` decide which rows it sees. A new table with personal data needs a `GRANT` and a policy in its migration. Use `systemPool` or `asSystem` only for work no user is behind.

### **Changing the database**

Add a numbered file to `src/migrations/` and list it in `index.js`. It is applied once, by itself, when the new version of the site starts, and `schema_history` records it. Never edit a migration that is already live.

### **Writing pages**

- Colours, fonts and corners come from `public/base.css`. Use its variables, not new colour codes.
- The Content-Security-Policy blocks code inside HTML. Write `data-onclick="save(4)"` instead of `onclick`, and put scripts in a file.
- Wrap each part of a page in `amiPart(box, task)`: when it fails, only that part shows an error with a Try again button.

### **Who can sign up**

- An email must be able to receive mail: temporary mail services, domains without a mail server and typing mistakes such as `gmial.com` are refused (`src/services/emailCheck.service.js`). The account is created only when the code from the email is entered. Unfinished sign-ups are deleted after 2 days.
- The rules for new passwords are in `public/password-rules.js`, used by the forms and by the server. The server also refuses passwords that are easy to guess. They apply to sign-up, password reset, new users and CSV files. Existing passwords keep working.

### **Many users**

- Vercel starts more instances by itself when there is more traffic. An instance that is full answers "try again" quickly, and the browser retries.
- Resumes go to Vercel Blob when `BLOB_READ_WRITE_TOKEN` is set. `npm run backup` then covers the database but **not** those files.
- `DATABASE_REPLICA_URL` sends reports to a Neon read replica. It pays off once the main database is busy, not before.
- `npm run load-test` measures how many visitors one instance can serve, on a throwaway database on this computer.

### **After each deployment**

`.github/workflows/deploy-check.yml` checks `/api/health` and puts the previous deployment back if it fails. In the GitHub repository settings, add the secret `VERCEL_TOKEN` (plus the variable `VERCEL_SCOPE` for a team). Without the token it only reports the failure.

---

## ✨ **Standout Features**

1. **AI-Powered Resume Analysis** – Validates actual resumes vs. random documents
2. **OCR Extraction** – Automatically extracts text from scanned PDFs
3. **Background Processing** – Asynchronous resume analysis without blocking requests
4. **Multi-role Platform** – Completely different interfaces for each user type
5. **Modern UI/UX** – Professional dark dashboard with smooth animations
6. **Scalable Architecture** – Modular controllers, services, and models
7. **Comprehensive Feedback Loop** – Multiple touchpoints for mentorship
8. **Bulk Operations** – Efficient CSV-based user import
