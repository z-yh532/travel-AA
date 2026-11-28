import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import Layout from './components/Layout';
import CardPage from './pages/CardPage';
import DailyPage from './pages/DailyPage';
import ExpensesPage from './pages/ExpensesPage';
import GroupsPage from './pages/GroupsPage';
import GroupSessionPage from './pages/GroupSessionPage';
import JoinPage from './pages/JoinPage';
import RecordPage, { AARecordPage } from './pages/RecordPage';
import SettlementPage from './pages/SettlementPage';

/** 根路径分流：带 ?join=CODE 时进入邀请加入页，否则是日常记账首页。
 *  邀请链接统一走 /join/CODE，这里保留对早年发出去的 /?join=CODE 旧链接的兼容。 */
function HomeRoute() {
  const [search] = useSearchParams();
  return search.get('join') ? <JoinPage /> : <DailyPage />;
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomeRoute />} />
        <Route path="record" element={<RecordPage />} />
        <Route path="record/:id" element={<RecordPage />} />
        <Route path="expenses" element={<ExpensesPage />} />
        <Route path="groups" element={<GroupsPage />} />
        <Route path="groups/:id" element={<GroupSessionPage />} />
        <Route path="groups/:id/record" element={<AARecordPage />} />
        <Route path="groups/:id/record/:expenseId" element={<AARecordPage />} />
        <Route path="join/:code" element={<JoinPage />} />
        <Route path="settlement" element={<SettlementPage />} />
        <Route path="card" element={<CardPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
