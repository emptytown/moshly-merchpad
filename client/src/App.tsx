import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider, useTheme } from "./contexts/ThemeContext";
import { MerchPadProvider } from "./contexts/MerchPadContext";
import { ProjectProvider } from "./contexts/ProjectContext";
import { MoshlyAuthProvider, useMoshlyAuth } from "./contexts/MoshlyAuthContext";
import AppShell from "./components/AppShell";
import MerchOffice from "./pages/MerchOffice";
import ProductEditorPage from "./pages/ProductEditorPage";
import StockPage from "./pages/StockPage";
import StockTransferPage from "./pages/StockTransferPage";
import TallyCounter from "./pages/TallyCounter";
import DetailInfo from "./pages/DetailInfo";
import Settings from "./pages/Settings";
import EndSaleScreen from "./pages/EndSaleScreen";
import AuthCallback from "./pages/AuthCallback";
import { hubLinkTarget, signInAgain } from "./lib/shell";
import { t } from './lib/lang';

const HUB_URL = import.meta.env.VITE_MOSHLY_HUB_URL ?? "https://moshly.io";

function LoadingScreen() {
  return (
    <div className="fixed inset-0 flex flex-col items-center justify-center bg-[#0E0F14]">
      <span className="font-bold text-xl tracking-tight mb-6" style={{ fontFamily: "Inter, sans-serif" }}>
        <span style={{ background: "linear-gradient(135deg,#6B5CFF,#C026D3)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>Merch</span>
        <span className="text-[#E6E7EB]">Pad</span>
      </span>
      <div className="w-6 h-6 rounded-full border-2 border-[#6B5CFF] border-t-transparent animate-spin" />
    </div>
  );
}

function GateScreen({ unreachable }: { unreachable: boolean }) {
  return (
    <div className="fixed inset-0 flex flex-col items-center justify-center bg-[#0E0F14] px-8">
      <div className="w-full max-w-[340px] flex flex-col items-center gap-6 text-center">
        {/* Wordmark */}
        <span className="font-black text-3xl tracking-tight" style={{ fontFamily: "Inter, sans-serif", letterSpacing: "-0.03em" }}>
          <span style={{ background: "linear-gradient(135deg,#6B5CFF,#C026D3)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>Merch</span>
          <span className="text-[#E6E7EB]">Pad</span>
        </span>

        <div className="w-full h-px" style={{ background: "linear-gradient(90deg, transparent, #2D3048, transparent)" }} />

        {/* Message */}
        <div className="flex flex-col gap-1.5">
          <p className="text-base font-bold text-[#E6E7EB]">{unreachable ? t('No connection.') : t('No active session found.')}</p>
          <p className="text-sm text-[#7B7F93]">
            {unreachable ? t('MerchPad needs a connection the first time you open it on this device.') : t('Please log in or sign up to continue.')}
          </p>
        </div>

        {/* CTAs */}
        <div className="w-full flex flex-col gap-3">
          <button type="button"
            onClick={unreachable ? () => window.location.reload() : signInAgain}
            className="w-full py-3 rounded-xl text-sm font-bold text-white text-center"
            style={{ background: "linear-gradient(135deg,#6B5CFF 0%,#C026D3 100%)" }}>
            {unreachable ? t('Try again') : t('Log In')}
          </button>
          {!unreachable && <a
            href="https://moshly.io/join" target={hubLinkTarget}
            className="w-full py-3 rounded-xl text-sm font-bold text-center"
            style={{ border: "1px solid #6B5CFF", color: "#9B8FFF" }}>
            {t('Sign Up')}
          </a>}
          <a
            href={HUB_URL} target={hubLinkTarget}
            className="text-xs text-[#7B7F93] hover:text-[#A4A7B5] transition-colors pt-1">
            {t('Visit Moshly.io')}
          </a>
        </div>

        <p className="text-[10px] text-[#3D4060] mt-2">{t('MerchPad is part of the Moshly ecosystem')}</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, unreachable } = useMoshlyAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <GateScreen unreachable={unreachable} />;
  // Inside the gate: they read the device's data, which belongs to the signed-in account
  return (
    <ProjectProvider>
      <MerchPadProvider>{children}</MerchPadProvider>
    </ProjectProvider>
  );
}

function ThemedToaster() {
  const { mode } = useTheme();
  return (
    <Toaster
      theme={mode}
      toastOptions={{
        style: {
          background: 'var(--nb-card)',
          border: 'var(--nb-border)',
          borderRadius: 'var(--nb-radius-control)',
          boxShadow: 'var(--nb-shadow-md)',
          color: 'var(--nb-ink)',
          fontFamily: 'var(--nb-font-family-base)',
        },
      }}
    />
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/auth/callback" component={AuthCallback} />
      <Route>
        <ProtectedRoute>
        <AppShell>
          <Switch>
            <Route path="/" component={MerchOffice} />
            <Route path="/new-product" component={ProductEditorPage} />
            <Route path="/edit-product" component={ProductEditorPage} />
            <Route path="/transfer" component={StockTransferPage} />
            <Route path="/stock" component={StockPage} />
            <Route path="/tally" component={TallyCounter} />
            <Route path="/end-sale" component={EndSaleScreen} />
            <Route path="/detail" component={DetailInfo} />
            <Route path="/settings" component={Settings} />
            <Route path="/404" component={NotFound} />
            <Route component={NotFound} />
          </Switch>
        </AppShell>
        </ProtectedRoute>
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <MoshlyAuthProvider>
        <ThemeProvider>
          <TooltipProvider>
            <ThemedToaster />
            <Router />
          </TooltipProvider>
        </ThemeProvider>
      </MoshlyAuthProvider>
    </ErrorBoundary>
  );
}

export default App;
