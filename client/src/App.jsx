import { Link, Route, Routes } from "react-router-dom";
import PatientChat from "./pages/PatientChat.jsx";
import Staff from "./pages/Staff.jsx";

export default function App() {
  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <nav className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-4">
          <Link
            to="/"
            className="max-w-[220px] truncate text-sm font-semibold text-teal-700 sm:max-w-none sm:text-base dark:text-teal-400"
          >
            Bright Roots Dental
          </Link>
          <div className="flex shrink-0 items-center gap-3 text-xs font-medium sm:gap-4 sm:text-sm">
            <Link to="/" className="hover:text-teal-700 dark:hover:text-teal-400">
              Patient Chat
            </Link>
            <Link to="/staff" className="hover:text-teal-700 dark:hover:text-teal-400">
              Staff
            </Link>
          </div>
        </nav>
      </header>
      <main className="mx-auto box-border w-full max-w-3xl px-3 py-4 sm:px-4 sm:py-6">
        <Routes>
          <Route path="/" element={<PatientChat />} />
          <Route path="/staff" element={<Staff />} />
        </Routes>
      </main>
    </div>
  );
}
