# Virtual Medical System

Full-stack React/Vite + Express/MySQL healthcare application with JWT authentication and role-based access.

## Structure

```
virtual-medical-system/
├── frontend/
│   ├── src/
│   │   ├── modules/
│   │   ├── App.jsx
│   │   ├── index.css
│   │   └── main.jsx
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
└── README.md
```

## Run

```bash
cp backend/.env.example backend/.env
cd backend
npm install
npm run migrate
npm start

# In another terminal
cd frontend
npm install
npm run dev
```

Frontend runs on `http://localhost:5173`; API runs on `http://localhost:5000`.

## Admin bootstrap

On first backend start, the default admin is created from `backend/utils/adminSeed.js`.
Change that credential before production deployment.

## Notes

Run `npm run migrate` after creating the MySQL database, then apply `backend/database/schema.sql` and `backend/database/seed.sql`.
API documentation is available at `/api-docs`. Frontend data services use `VITE_API_URL`; localStorage is limited to JWT/UI preferences while server data is stored in MySQL.
