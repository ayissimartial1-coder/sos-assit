import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import {
  emergencyCategories,
  statusLabels,
  type AlertStatus,
} from "@sos/shared";

import { supabase } from "./supabase";

type AlertRow = {
  id: string;
  category_id: string;
  status: AlertStatus;
  created_at: string;
  user_id: string;
  location: { coordinates?: [number, number] } | null;
  location_accuracy_m: number | null;
};

function getNextStatus(status: AlertStatus): AlertStatus | null {
  const transitions: Partial<Record<AlertStatus, AlertStatus>> = {
    received: "acknowledged",
    acknowledged: "assigned",
    assigned: "dispatch_confirmed",
    dispatch_confirmed: "resolved",
  };

  return transitions[status] ?? null;
}

function getActionLabel(status: AlertStatus): string {
  const labels: Partial<Record<AlertStatus, string>> = {
    acknowledged: "Acknowledge",
    assigned: "Assign",
    dispatch_confirmed: "Confirm dispatch",
    resolved: "Mark resolved",
  };

  return labels[status] ?? "";
}

export default function App() {
  // Authentication fields
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  // Authentication loading states
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isSendingLink, setIsSendingLink] = useState(false);
  const [isSettingPassword, setIsSettingPassword] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);

  // Authentication status
  const [linkSent, setLinkSent] = useState(false);
  const [isRecoverySession, setIsRecoverySession] = useState(false);

  const [userId, setUserId] = useState<string | null>(null);
  const [isResponder, setIsResponder] = useState(false);

  // Dashboard state
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [loading, setLoading] = useState(false);

  // Feedback
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Authentication and session management
  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) {
        setError(sessionError.message);
      }

      setUserId(data.session?.user.id ?? null);
    });

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      setUserId(session?.user.id ?? null);

      if (event === "PASSWORD_RECOVERY") {
        setIsRecoverySession(true);
        setMessage("Enter your new password below.");
        setError("");
      }
    });

    return () => data.subscription.unsubscribe();
  }, []);

  // Retrieve alerts belonging to the responder's active organization
  const loadAlerts = useCallback(async () => {
    if (!supabase || !userId) return;

    setLoading(true);
    setError("");

    try {
      const { data: membership, error: membershipError } = await supabase
        .from("organization_memberships")
        .select("organization_id")
        .eq("user_id", userId)
        .eq("active", true)
        .limit(1);

      if (membershipError) {
        throw membershipError;
      }

      if (!membership?.length) {
        setIsResponder(false);
        setAlerts([]);
        return;
      }

      setIsResponder(true);

      const { data, error: queryError } = await supabase
        .from("alerts")
        .select(
          "id, category_id, status, created_at, user_id, location, location_accuracy_m",
        )
        .order("created_at", { ascending: false })
        .limit(100);

      if (queryError) {
        throw queryError;
      }

      setAlerts((data ?? []) as AlertRow[]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to retrieve emergency alerts.",
      );
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  // Send passwordless sign-in link
  async function sendSignInLink() {
    if (!supabase || isSendingLink) return;

    if (!email.trim()) {
      setError("Please enter your email address.");
      return;
    }

    setIsSendingLink(true);
    setError("");
    setMessage("");

    try {
      const { error: authError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          emailRedirectTo: window.location.origin,
        },
      });

      if (authError) {
        throw authError;
      }

      setLinkSent(true);
      setMessage("Sign-in link sent. Please check your inbox.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to send the sign-in link.",
      );
    } finally {
      setIsSendingLink(false);
    }
  }

  // Sign in using email and password
  async function signInWithPassword() {
    if (!supabase || isSigningIn) return;

    setError("");
    setMessage("");
    setIsSigningIn(true);

    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (authError) {
        throw authError;
      }

      setPassword("");
      setMessage("Successfully signed in.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to sign in. Please check your credentials.",
      );
    } finally {
      setIsSigningIn(false);
    }
  }

  // Set or change password for authenticated user
  async function setAccountPassword() {
    if (!supabase || isSettingPassword) return;

    setError("");
    setMessage("");

    if (password.length < 8) {
      setError("Your password must contain at least 8 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Your passwords do not match.");
      return;
    }

    setIsSettingPassword(true);

    try {
      const { error: passwordError } = await supabase.auth.updateUser({
        password,
      });

      if (passwordError) {
        throw passwordError;
      }

      setPassword("");
      setConfirmPassword("");

      setMessage("Your password has been updated successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update your password.",
      );
    } finally {
      setIsSettingPassword(false);
    }
  }

  // Send password recovery email
  async function sendPasswordReset() {
    if (!supabase || isSendingReset) return;

    if (!email.trim()) {
      setError("Please enter your email address first.");
      return;
    }

    setError("");
    setMessage("");
    setIsSendingReset(true);

    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        email.trim(),
        {
          redirectTo: window.location.origin,
        },
      );

      if (resetError) {
        throw resetError;
      }

      setMessage(
        "If an account exists for this email, a recovery link will be sent.",
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to send the recovery email.",
      );
    } finally {
      setIsSendingReset(false);
    }
  }

  // Update password after opening recovery link
  async function updateRecoveredPassword() {
    if (!supabase || isSettingPassword) return;

    setError("");
    setMessage("");

    if (newPassword.length < 8) {
      setError("Your new password must contain at least 8 characters.");
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setError("Your passwords do not match.");
      return;
    }

    setIsSettingPassword(true);

    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        throw updateError;
      }

      setNewPassword("");
      setConfirmNewPassword("");
      setIsRecoverySession(false);

      setMessage("Your password has been reset successfully.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to reset your password.",
      );
    } finally {
      setIsSettingPassword(false);
    }
  }

  // Update an alert's status through the Supabase RPC
  async function updateStatus(alertId: string, status: AlertStatus) {
    if (!supabase) return;

    setError("");
    setMessage("");

    try {
      const { error: updateError } = await supabase.rpc("update_alert_status", {
        p_alert_id: alertId,
        p_status: status,
      });

      if (updateError) {
        throw updateError;
      }

      setMessage(`Alert updated: ${statusLabels[status]}.`);

      await loadAlerts();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to update the alert status.",
      );
    }
  }

  // Sign out
  async function signOut() {
    if (!supabase) return;

    const { error: signOutError } = await supabase.auth.signOut();

    if (signOutError) {
      setError(signOutError.message);
    }
  }

  // Supabase configuration check
  if (!supabase) {
    return (
      <main className="config-screen">
        <ShieldCheck size={34} />

        <h1>Responder console</h1>

        <p>
          Configure the local Supabase URL and anon key to connect a development
          project.
        </p>

        <p className="warning">
          This console is not connected to emergency dispatch.
        </p>
      </main>
    );
  }

  // Password recovery screen
  if (isRecoverySession) {
    return (
      <main className="login-shell">
        <form
          className="login-card"
          onSubmit={(event) => {
            event.preventDefault();
            void updateRecoveredPassword();
          }}
        >
          <div className="brand-mark">
            <ShieldCheck size={24} />
          </div>

          <p className="eyebrow">SOS ASSIST · ACCOUNT RECOVERY</p>

          <h1>Reset your password</h1>

          <p>Choose a new password for your SOS Assist account.</p>

          <label htmlFor="recovery-password">New password</label>

          <input
            id="recovery-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
          />

          <label htmlFor="recovery-confirm-password">
            Confirm new password
          </label>

          <input
            id="recovery-confirm-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={confirmNewPassword}
            onChange={(event) => setConfirmNewPassword(event.target.value)}
          />

          <button
            className="primary-button"
            type="submit"
            disabled={isSettingPassword}
          >
            {isSettingPassword ? "Updating..." : "Update password"}
          </button>

          {error && <p className="error">{error}</p>}

          {message && <p>{message}</p>}
        </form>
      </main>
    );
  }

  // Login screen
  if (!userId) {
    return (
      <main className="login-shell">
        <form
          className="login-card"
          onSubmit={(event) => {
            event.preventDefault();
            void signInWithPassword();
          }}
        >
          <div className="brand-mark">
            <ShieldCheck size={24} />
          </div>

          <p className="eyebrow">SOS ASSIST · CAMEROON PILOT FOUNDATION</p>

          <h1>Responder sign in</h1>

          <p>
            Access is limited to authenticated users assigned to an active
            response organization.
          </p>

          <label htmlFor="email">Work email</label>

          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />

          <label htmlFor="password">Password</label>

          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />

          <button
            className="primary-button"
            type="submit"
            disabled={isSigningIn}
          >
            {isSigningIn ? "Signing in..." : "Sign in with password"}
          </button>

          <button
            className="text-button"
            type="button"
            onClick={() => void sendPasswordReset()}
            disabled={isSendingReset}
          >
            {isSendingReset ? "Sending..." : "Forgot password?"}
          </button>

          <button
            className="text-button"
            type="button"
            onClick={() => void sendSignInLink()}
            disabled={isSendingLink}
          >
            {isSendingLink ? "Sending..." : "Sign in with a magic link"}
          </button>

          {linkSent && (
            <p>
              Check your inbox and open the sign-in link in this browser. Check
              Spam/Junk if it is missing.
            </p>
          )}

          {error && <p className="error">{error}</p>}

          {message && <p>{message}</p>}

          <p className="warning">
            Test foundation only. No live dispatch or response partner is
            connected.
          </p>
        </form>
      </main>
    );
  }

  // Responder dashboard
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <ShieldCheck size={21} />
          </div>

          <span>SOS Assist</span>
        </div>

        <div className="side-label">OPERATIONS</div>

        <div className="nav-active">
          <Activity size={17} />
          Emergency alerts
        </div>

        <div className="sidebar-foot">Cameroon · Development environment</div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div>
            <p className="eyebrow">RESPONSE OPERATIONS</p>
            <h1>Emergency alerts</h1>
          </div>

          <div className="top-actions">
            <button
              className="icon-button"
              onClick={() => void loadAlerts()}
              disabled={loading}
              aria-label="Refresh alerts"
            >
              <RefreshCw size={17} />
            </button>

            <button className="text-button" onClick={() => void signOut()}>
              <LogOut size={16} />
              Sign out
            </button>
          </div>
        </header>

        <div className="env-banner">
          <AlertTriangle size={18} />

          <div>
            <strong>
              Development environment — not connected to emergency dispatch
            </strong>

            <span>
              Do not use this MVP for real-world emergencies. Dispatch has not
              been configured.
            </span>
          </div>
        </div>

        {error && <div className="feedback error">{error}</div>}

        {message && <div className="feedback success">{message}</div>}

        <section
          className="table-card"
          style={{ padding: "24px", marginBottom: "24px" }}
        >
          <div className="table-heading">
            <div>
              <h2>Account security</h2>
              <p>Set or change your password for future sign-ins.</p>
            </div>
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void setAccountPassword();
            }}
            style={{ display: "grid", gap: "12px", maxWidth: "420px" }}
          >
            <label htmlFor="new-password">New password</label>

            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 8 characters"
            />

            <label htmlFor="confirm-password">Confirm password</label>

            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Enter your password again"
            />

            <button
              className="primary-button"
              type="submit"
              disabled={isSettingPassword}
            >
              {isSettingPassword ? "Saving..." : "Update account password"}
            </button>
          </form>
        </section>

        {!isResponder ? (
          <section className="empty-card">
            <div className="empty-icon">
              <ShieldCheck size={24} />
            </div>

            <h2>Responder access is not enabled</h2>

            <p>
              This account does not have an active responder membership. Access
              must be granted by an authorized organization administrator.
            </p>
          </section>
        ) : (
          <>
            <section className="stats-row">
              <div className="stat-card">
                <span>Visible alerts</span>
                <strong>{alerts.length}</strong>
                <small>Within your authorized scope</small>
              </div>

              <div className="stat-card">
                <span>Awaiting acknowledgement</span>

                <strong>
                  {alerts.filter((alert) => alert.status === "received").length}
                </strong>

                <small>Service receipt is not dispatch</small>
              </div>

              <div className="stat-card">
                <span>Dashboard status</span>
                <strong className="status-live">Connected</strong>
                <small>Refresh to retrieve updates</small>
              </div>
            </section>

            <section className="table-card">
              <div className="table-heading">
                <div>
                  <h2>Incoming requests</h2>

                  <p>
                    Only alerts routed to your active organization are visible.
                  </p>
                </div>

                <button
                  className="refresh-label"
                  onClick={() => void loadAlerts()}
                  disabled={loading}
                >
                  <RefreshCw size={15} />
                  Refresh
                </button>
              </div>

              {loading ? (
                <div className="empty-state">Loading authorized alerts…</div>
              ) : alerts.length === 0 ? (
                <div className="empty-state">
                  No alerts are currently routed to your organization.
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Request</th>
                        <th>Category</th>
                        <th>Received</th>
                        <th>Location</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>

                    <tbody>
                      {alerts.map((alert) => {
                        const category =
                          emergencyCategories.find(
                            (item) => item.id === alert.category_id,
                          )?.label ?? alert.category_id;

                        const coords = alert.location?.coordinates;

                        const nextStatus = getNextStatus(alert.status);

                        return (
                          <tr key={alert.id}>
                            <td>
                              <strong>#{alert.id.slice(0, 8)}</strong>
                              <small>User {alert.user_id.slice(0, 8)}</small>
                            </td>

                            <td>{category}</td>

                            <td>
                              {new Date(alert.created_at).toLocaleString()}
                            </td>

                            <td>
                              {coords
                                ? `${coords[1].toFixed(4)}, ${coords[0].toFixed(4)}`
                                : "Not available"}
                            </td>

                            <td>
                              <span className={`badge ${alert.status}`}>
                                {statusLabels[alert.status]}
                              </span>
                            </td>

                            <td>
                              {nextStatus && (
                                <button
                                  className="row-action"
                                  onClick={() =>
                                    void updateStatus(alert.id, nextStatus)
                                  }
                                >
                                  {getActionLabel(nextStatus)}
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}

        <footer>
          Dashboard updates are manual in this MVP. A status change is an
          auditable responder action; dispatch must be confirmed by an
          authorized responder.
        </footer>
      </main>
    </div>
  );
}
