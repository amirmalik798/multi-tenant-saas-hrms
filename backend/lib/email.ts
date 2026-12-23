type OrganizationAdminInvitationEmail = {
  to: string;
  organizationName: string;
  invitationUrl: string;
  expiresAt: string | Date;
};

type EmployeeInvitationEmail = {
  to: string;
  organizationName: string;
  employeeName: string;
  workforceRole: string;
  invitationUrl: string;
  expiresAt: string | Date;
};

type PasswordResetEmail = {
  to: string;
  resetUrl: string;
  expiresAt: string | Date;
  roleName?: string;
  organizationName?: string | null;
};

type PasswordChangedNotificationEmail = {
  to: string;
  changedAt: string | Date;
  roleName?: string;
  organizationName?: string | null;
  changeType?: "PASSWORD_CHANGED" | "PASSWORD_RESET";
};

type EmailRequest = {
  category: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
};

type UkSponsorshipDocumentExpiryReminderEmail = {
  to: string;
  organizationName: string;
  employeeName: string;
  employeeCode: string;
  documentLabel: string;
  expiryDate: string;
  workspaceUrl?: string | null;
  idempotencyKey: string;
};

type UkSponsorshipEmployeeDocumentExpiryReminderEmail = {
  to: string;
  organizationName: string;
  employeeName: string;
  documentLabel: string;
  expiryDate: string;
  idempotencyKey: string;
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character];
  });
}

const ACCOUNT_ROLE_LABELS: Readonly<Record<string, string>> = {
  SUPER_ADMIN: "Super Admin",
  ORGANIZATION_ADMIN: "Organization Admin",
  HR_MANAGER: "HR Manager",
  DEPARTMENT_MANAGER: "Department Manager",
  EMPLOYEE: "Employee",
};

const WORKFORCE_ROLE_LABELS: Readonly<Record<string, string>> = {
  HR_MANAGER: "HR Manager",
  DEPARTMENT_MANAGER: "Department Manager",
  EMPLOYEE: "Employee",
};

function accountRoleLabel(roleName?: string): string | null {
  return roleName ? ACCOUNT_ROLE_LABELS[roleName] ?? null : null;
}

function workforceRoleLabel(roleName: string): string {
  return WORKFORCE_ROLE_LABELS[roleName] ?? "Workforce Member";
}

function getEmailMode(): "sandbox" | "resend" {
  const mode = process.env.EMAIL_MODE?.trim().toLowerCase() || "resend";

  if (mode !== "sandbox" && mode !== "resend") {
    throw new Error('EMAIL_MODE must be either "resend" or "sandbox".');
  }

  return mode;
}

function getMailtrapConfiguration() {
  if (getEmailMode() !== "sandbox") {
    throw new Error(
      "Mailtrap Sandbox is available only when EMAIL_MODE=sandbox.",
    );
  }

  const apiToken = process.env.MAILTRAP_API_TOKEN?.trim();
  const inboxId = process.env.MAILTRAP_INBOX_ID?.trim();

  if (!apiToken || !inboxId || !/^\d+$/.test(inboxId)) {
    throw new Error(
      "Mailtrap API token or Inbox ID is not configured.",
    );
  }

  return {
    apiToken,
    inboxId,
    fromEmail:
      process.env.MAIL_FROM_EMAIL?.trim() || "no-reply@example.com",
    fromName: process.env.MAIL_FROM_NAME?.trim() || "HRMS Platform",
  };
}

function getResendConfiguration() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.MAIL_FROM_EMAIL?.trim();
  const fromName = process.env.MAIL_FROM_NAME?.trim() || "HRMS Platform";

  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured.");
  }

  if (!fromEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) {
    throw new Error("MAIL_FROM_EMAIL must be a valid address on your verified Resend domain.");
  }

  return { apiKey, fromEmail, fromName };
}

async function sendSandboxEmail({
  category,
  to,
  subject,
  text,
  html,
}: EmailRequest): Promise<void> {
  const {
    apiToken,
    inboxId,
    fromEmail,
    fromName,
  } = getMailtrapConfiguration();

  let response: Response;

  try {
    response = await fetch(
      `https://sandbox.api.mailtrap.io/api/send/${inboxId}`,
      {
        method: "POST",
        headers: {
          "Api-Token": apiToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: {
            email: fromEmail,
            name: fromName,
          },
          to: [{ email: to }],
          subject,
          text,
          html,
          category,
        }),
        signal: AbortSignal.timeout(30000),
      },
    );
  } catch (error) {
    console.error(
      `Mailtrap Sandbox request failed for ${category}:`,
      error instanceof Error ? error.name : "Unknown error",
    );

    throw new Error(
      "Could not reach the Mailtrap Sandbox email service.",
    );
  }

  if (!response.ok) {
    console.error(
      `Mailtrap Sandbox rejected ${category}: HTTP ${response.status}.`,
    );

    throw new Error(
      `Mailtrap Sandbox rejected the email (HTTP ${response.status}).`,
    );
  }
}

async function sendResendEmail({
  category,
  to,
  subject,
  text,
  html,
  idempotencyKey,
}: EmailRequest): Promise<void> {
  const { apiKey, fromEmail, fromName } = getResendConfiguration();
  let response: Response;

  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: `${fromName} <${fromEmail}>`,
        to: [to],
        subject,
        text,
        html,
        tags: [{
          name: "category",
          value:
            category
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "_")
              .replace(/^_+|_+$/g, "")
              .slice(0, 256) || "transactional_email",
        }],
      }),
      signal: AbortSignal.timeout(30000),
    });
  } catch (error) {
    console.error(
      `Resend request failed for ${category}:`,
      error instanceof Error ? error.name : "Unknown error",
    );
    throw new Error("Could not reach the Resend email service.");
  }

  if (!response.ok) {
    const responseBody = await response.text().catch(() => "");
    console.error(
      `Resend rejected ${category}: HTTP ${response.status}.`,
      responseBody.slice(0, 500),
    );
    throw new Error(`Resend rejected the email (HTTP ${response.status}).`);
  }

  let result: { id?: unknown };

  try {
    const parsed: unknown = await response.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("Invalid response structure.");
    }
    result = parsed as { id?: unknown };
  } catch {
    throw new Error("Resend returned an unexpected response format.");
  }

  if (typeof result.id !== "string" || !result.id) {
    throw new Error("Resend did not confirm email acceptance.");
  }

  console.info("Resend accepted transactional email.", {
    category,
    emailId: result.id,
  });
}

async function sendConfiguredEmail(
  email: EmailRequest,
): Promise<void> {
  const mode = getEmailMode();

  if (mode === "sandbox") {
    await sendSandboxEmail(email);
    return;
  }

  await sendResendEmail(email);
}

export async function sendOrganizationAdminInvitationEmail({
  to,
  organizationName,
  invitationUrl,
  expiresAt,
}: OrganizationAdminInvitationEmail): Promise<void> {
  const safeOrganizationName = escapeHtml(organizationName);
  const safeInvitationUrl = escapeHtml(invitationUrl);
  const expiryText = new Date(expiresAt).toUTCString();

  await sendConfiguredEmail({
    category: "Organization Admin Invitation",
    to,
    subject: `Invitation to ${organizationName} - HRMS Platform`,
    text: [
      `You have been invited to administer ${organizationName}.`,
      "",
      `Accept your invitation: ${invitationUrl}`,
      "",
      `This invitation expires at: ${expiryText}`,
      "",
      "If you were not expecting this invitation, you can ignore this email.",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:28px 12px;background:#080d15;font-family:Arial,Helvetica,sans-serif;color:#e8eef7;line-height:1.6">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:620px;margin:0 auto;border-collapse:separate;border-spacing:0">
          <tr><td style="padding:0 4px 16px">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:38px;height:38px;border-radius:12px;background:#75c7ff;color:#07111d;text-align:center;vertical-align:middle;font-size:19px;font-weight:900">H</td>
              <td style="padding-left:11px"><div style="font-size:15px;font-weight:800;letter-spacing:.02em;color:#f8fbff">HRMS <span style="color:#75c7ff">Platform</span></div><div style="font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#8394aa">People operations, thoughtfully connected</div></td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:30px 28px;background:#111a28;border:1px solid #29384b;border-radius:18px">
            <div style="display:inline-block;padding:5px 9px;border:1px solid #3e83a6;border-radius:999px;color:#9bdcff;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">Organization administrator</div>
            <h1 style="margin:18px 0 10px;font-size:26px;line-height:1.2;letter-spacing:-.03em;color:#f8fbff">You’re invited to your workspace.</h1>
            <p style="margin:0 0 14px;font-size:15px;color:#c1ccda">You have been invited to administer <strong style="color:#fff">${safeOrganizationName}</strong> on HRMS Platform.</p>
            <p style="margin:0 0 24px;font-size:14px;color:#9aa9bb">Accept your invitation to set up your account and access your organization workspace.</p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px"><tr><td align="center" bgcolor="#75c7ff" style="border-radius:10px"><a href="${safeInvitationUrl}" style="display:inline-block;padding:13px 22px;border:1px solid #75c7ff;border-radius:10px;color:#07111d;text-decoration:none;font-size:14px;font-weight:800">Accept invitation&nbsp; →</a></td></tr></table>
            <div style="padding:13px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d"><div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Invitation expires</div><div style="margin-top:4px;font-size:13px;color:#d4deeb">${escapeHtml(expiryText)}</div></div>
            <p style="margin:20px 0 0;font-size:12px;color:#7f90a6">If you were not expecting this invitation, you can safely ignore this email. For security, do not forward your invitation link.</p>
          </td></tr>
          <tr><td style="padding:16px 8px 0;text-align:center;font-size:11px;line-height:1.7;color:#64758c">Sent by HRMS Platform · This is an automated invitation email.</td></tr>
        </table>
      </div>
    `,
  });
}

export async function sendEmployeeInvitationEmail({
  to,
  organizationName,
  employeeName,
  workforceRole,
  invitationUrl,
  expiresAt,
}: EmployeeInvitationEmail): Promise<void> {
  const greetingName = employeeName.trim() || "there";
  const displayRoleName = workforceRoleLabel(workforceRole);

  const safeEmployeeName = escapeHtml(greetingName);
  const safeOrganizationName = escapeHtml(organizationName);
  const safeWorkforceRole = escapeHtml(displayRoleName);
  const safeInvitationUrl = escapeHtml(invitationUrl);
  const expiryText = new Date(expiresAt).toUTCString();

  await sendConfiguredEmail({
    category: displayRoleName + " Invitation",
    to,
    subject: `Invitation to join ${organizationName} as ${displayRoleName} - HRMS Platform`,
    text: [
      `Hello ${greetingName},`,
      "",
      `You have been invited to join ${organizationName} on HRMS Platform as ${displayRoleName}.`,
      "",
      `Accept your invitation: ${invitationUrl}`,
      "",
      `This invitation expires at: ${expiryText}`,
      "",
      "If you were not expecting this invitation, you can ignore this email.",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:28px 12px;background:#080d15;font-family:Arial,Helvetica,sans-serif;color:#e8eef7;line-height:1.6">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:620px;margin:0 auto;border-collapse:separate;border-spacing:0">
          <tr><td style="padding:0 4px 16px">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:38px;height:38px;border-radius:12px;background:#75c7ff;color:#07111d;text-align:center;vertical-align:middle;font-size:19px;font-weight:900">H</td>
              <td style="padding-left:11px"><div style="font-size:15px;font-weight:800;letter-spacing:.02em;color:#f8fbff">HRMS <span style="color:#75c7ff">Platform</span></div><div style="font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#8394aa">Your work, clearly connected</div></td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:30px 28px;background:#111a28;border:1px solid #29384b;border-radius:18px">
            <div style="display:inline-block;padding:5px 9px;border:1px solid #3e83a6;border-radius:999px;color:#9bdcff;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">${safeWorkforceRole} invitation</div>
            <h1 style="margin:18px 0 10px;font-size:26px;line-height:1.2;letter-spacing:-.03em;color:#f8fbff">Welcome to ${safeOrganizationName}.</h1>
            <p style="margin:0 0 14px;font-size:15px;color:#c1ccda">Hello <strong style="color:#fff">${safeEmployeeName}</strong>, you have been invited to join your organization’s HRMS workspace.</p>
            <div style="margin:18px 0 22px;padding:13px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d"><div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Your assigned role</div><div style="margin-top:4px;font-size:14px;font-weight:700;color:#eaf5ff">${safeWorkforceRole}</div></div>
            <p style="margin:0 0 24px;font-size:14px;color:#9aa9bb">Accept this invitation and set up your account to access your ${safeWorkforceRole} workspace.</p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px"><tr><td align="center" bgcolor="#75c7ff" style="border-radius:10px"><a href="${safeInvitationUrl}" style="display:inline-block;padding:13px 22px;border:1px solid #75c7ff;border-radius:10px;color:#07111d;text-decoration:none;font-size:14px;font-weight:800">Accept invitation&nbsp; →</a></td></tr></table>
            <div style="padding:13px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d"><div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Invitation expires</div><div style="margin-top:4px;font-size:13px;color:#d4deeb">${escapeHtml(expiryText)}</div></div>
            <p style="margin:20px 0 0;font-size:12px;color:#7f90a6">If you were not expecting this invitation, you can safely ignore this email. For security, do not forward your invitation link.</p>
          </td></tr>
          <tr><td style="padding:16px 8px 0;text-align:center;font-size:11px;line-height:1.7;color:#64758c">Sent by HRMS Platform · This is an automated invitation email.</td></tr>
        </table>
      </div>
    `,
  });
}

export async function sendPasswordResetEmail({
  to,
  resetUrl,
  expiresAt,
  roleName,
  organizationName,
}: PasswordResetEmail): Promise<void> {
  const safeResetUrl = escapeHtml(resetUrl);
  const expiryText = new Date(expiresAt).toUTCString();
  const roleLabel = accountRoleLabel(roleName);
  const accountDescription = roleLabel
    ? "Account type: " + roleLabel + (organizationName ? " · Organization: " + organizationName : "")
    : "Account type: HRMS Platform";
  const safeAccountDescription = escapeHtml(accountDescription);

  await sendConfiguredEmail({
    category: roleLabel ? "Password Reset - " + roleLabel : "Password Reset",
    to,
    subject: "Reset your" + (roleLabel ? " " + roleLabel : "") + " password - HRMS Platform",
    text: [
      "We received a request to reset the password for your HRMS Platform account.",
      "",
      accountDescription,
      "",
      `Reset your password using this link: ${resetUrl}`,
      "",
      `This link expires at: ${expiryText}`,
      "",
      "If you did not request this password reset, ignore this email. Your password will not change unless the reset link is used.",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:28px 12px;background:#080d15;font-family:Arial,Helvetica,sans-serif;color:#e8eef7;line-height:1.6">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:620px;margin:0 auto;border-collapse:separate;border-spacing:0">
          <tr><td style="padding:0 4px 16px">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:38px;height:38px;border-radius:12px;background:#75c7ff;color:#07111d;text-align:center;vertical-align:middle;font-size:19px;font-weight:900">H</td>
              <td style="padding-left:11px"><div style="font-size:15px;font-weight:800;letter-spacing:.02em;color:#f8fbff">HRMS <span style="color:#75c7ff">Platform</span></div><div style="font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#8394aa">People operations, thoughtfully connected</div></td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:30px 28px;background:#111a28;border:1px solid #29384b;border-radius:18px">
            <div style="display:inline-block;padding:5px 9px;border:1px solid #3e83a6;border-radius:999px;color:#9bdcff;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">Account security</div>
            <h1 style="margin:18px 0 10px;font-size:26px;line-height:1.2;letter-spacing:-.03em;color:#f8fbff">Reset your password.</h1>
            <p style="margin:0 0 14px;font-size:15px;color:#c1ccda">We received a request to reset the password for your HRMS Platform account.</p>
            <div style="margin:16px 0 20px;padding:12px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d;color:#d4deeb;font-size:12px">${safeAccountDescription}</div>
            <p style="margin:0 0 24px;font-size:14px;color:#9aa9bb">Use the secure button below to choose a new password. If you did not request this, you can safely ignore this email.</p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px"><tr><td align="center" bgcolor="#75c7ff" style="border-radius:10px"><a href="${safeResetUrl}" style="display:inline-block;padding:13px 22px;border:1px solid #75c7ff;border-radius:10px;color:#07111d;text-decoration:none;font-size:14px;font-weight:800">Reset password&nbsp; →</a></td></tr></table>
            <div style="padding:13px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d"><div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Reset link expires</div><div style="margin-top:4px;font-size:13px;color:#d4deeb">${escapeHtml(expiryText)}</div></div>
            <p style="margin:20px 0 0;font-size:12px;color:#7f90a6">For your security, never forward this link. Your password will not change unless the link is used.</p>
          </td></tr>
          <tr><td style="padding:16px 8px 0;text-align:center;font-size:11px;line-height:1.7;color:#64758c">Sent by HRMS Platform · This is an automated account security email.</td></tr>
        </table>
      </div>
    `,
  });
}

export async function sendPasswordChangedNotificationEmail({
  to,
  changedAt,
  roleName,
  organizationName,
  changeType = "PASSWORD_CHANGED",
}: PasswordChangedNotificationEmail): Promise<void> {
  const changedAtText = new Date(changedAt).toUTCString();
  const roleLabel = accountRoleLabel(roleName);
  const actionText = changeType === "PASSWORD_RESET" ? "reset" : "changed";
  const accountDescription = roleLabel
    ? "Account type: " + roleLabel + (organizationName ? " · Organization: " + organizationName : "")
    : "Account type: HRMS Platform";
  const safeAccountDescription = escapeHtml(accountDescription);
  const contactInstruction = roleName === "SUPER_ADMIN"
    ? "If you did not make this change, contact your platform administrator or HRMS support immediately."
    : roleName === "ORGANIZATION_ADMIN"
      ? "If you did not make this change, contact your platform administrator immediately."
      : "If you did not make this change, contact your Organization Admin immediately.";
  const safeContactInstruction = escapeHtml(contactInstruction);

  await sendConfiguredEmail({
    category: changeType === "PASSWORD_RESET" ? "Password Reset Completed Security Notification" : "Password Changed Security Notification",
    to,
    subject: "Your" + (roleLabel ? " " + roleLabel : "") + " HRMS Platform password was " + actionText,
    text: [
      "The password for your HRMS Platform account was " + actionText + " successfully.",
      "",
      accountDescription,
      "",
      `Date and time: ${changedAtText}`,
      "",
      "If you made this change, no further action is required.",
      "",
      contactInstruction,
      "",
      "For your security, this notification does not contain your password.",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:28px 12px;background:#080d15;font-family:Arial,Helvetica,sans-serif;color:#e8eef7;line-height:1.6">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:620px;margin:0 auto;border-collapse:separate;border-spacing:0">
          <tr><td style="padding:0 4px 16px">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:38px;height:38px;border-radius:12px;background:#75c7ff;color:#07111d;text-align:center;vertical-align:middle;font-size:19px;font-weight:900">H</td>
              <td style="padding-left:11px"><div style="font-size:15px;font-weight:800;letter-spacing:.02em;color:#f8fbff">HRMS <span style="color:#75c7ff">Platform</span></div><div style="font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#8394aa">People operations, thoughtfully connected</div></td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:30px 28px;background:#111a28;border:1px solid #29384b;border-radius:18px">
            <div style="display:inline-block;padding:5px 9px;border:1px solid #3e83a6;border-radius:999px;color:#9bdcff;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">Security notification</div>
            <h1 style="margin:18px 0 10px;font-size:26px;line-height:1.2;letter-spacing:-.03em;color:#f8fbff">Your password was ${actionText}.</h1>
            <p style="margin:0 0 18px;font-size:15px;color:#c1ccda">The password for your HRMS Platform account was ${actionText} successfully.</p>
            <div style="margin:0 0 18px;padding:12px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d;color:#d4deeb;font-size:12px">${safeAccountDescription}</div>
            <div style="padding:13px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d"><div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Change recorded</div><div style="margin-top:4px;font-size:13px;color:#d4deeb">${escapeHtml(changedAtText)}</div></div>
            <p style="margin:20px 0 16px;font-size:14px;color:#9aa9bb">If you made this change, no further action is required.</p>
            <div style="padding:15px;border:1px solid #7d493d;border-radius:12px;background:#211719"><div style="font-size:12px;font-weight:800;color:#ffb8a8">Didn’t change your password?</div><p style="margin:6px 0 0;font-size:13px;color:#e6c1b9">${safeContactInstruction}</p></div>
            <p style="margin:20px 0 0;font-size:12px;color:#7f90a6">For your security, this notification never includes your password.</p>
          </td></tr>
          <tr><td style="padding:16px 8px 0;text-align:center;font-size:11px;line-height:1.7;color:#64758c">Sent by HRMS Platform · This is an automated account security email.</td></tr>
        </table>
      </div>
    `,
  });
}

export async function sendUkSponsorshipDocumentExpiryReminderEmail({
  to,
  organizationName,
  employeeName,
  employeeCode,
  documentLabel,
  expiryDate,
  workspaceUrl,
  idempotencyKey,
}: UkSponsorshipDocumentExpiryReminderEmail): Promise<void> {
  const parsedExpiry = new Date(`${expiryDate.slice(0, 10)}T00:00:00.000Z`);
  if (
    Number.isNaN(parsedExpiry.getTime()) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate.slice(0, 10))
  ) {
    throw new Error("UK sponsorship expiry reminder contains invalid date metadata.");
  }

  const expiryText = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsedExpiry);
  const safeOrganizationName = escapeHtml(organizationName);
  const safeEmployeeName = escapeHtml(employeeName);
  const safeEmployeeCode = escapeHtml(employeeCode);
  const safeDocumentLabel = escapeHtml(documentLabel);
  const safeExpiryText = escapeHtml(expiryText);
  const safeWorkspaceUrl = workspaceUrl ? escapeHtml(workspaceUrl) : null;
  const subject = `UK sponsorship action: ${documentLabel} expires on ${expiryText}`;

  const actionMarkup = safeWorkspaceUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 18px"><tr><td align="center" bgcolor="#75c7ff" style="border-radius:10px"><a href="${safeWorkspaceUrl}" style="display:inline-block;padding:13px 22px;border:1px solid #75c7ff;border-radius:10px;color:#07111d;text-decoration:none;font-size:14px;font-weight:800">Open UK sponsorship&nbsp; →</a></td></tr></table>`
    : "";

  await sendConfiguredEmail({
    category: "UK Sponsorship Document Expiry Reminder",
    to,
    subject,
    idempotencyKey,
    text: [
      `A UK sponsorship document for ${employeeName} at ${organizationName} is approaching its recorded expiry date.`,
      "",
      `Employee: ${employeeName}`,
      `Employee code: ${employeeCode}`,
      `Document: ${documentLabel}`,
      `Expiry date: ${expiryText}`,
      "",
      "Please review the current evidence and arrange an updated document before it expires. If a replacement has already been uploaded, confirm that its expiry date is recorded in HRMS.",
      workspaceUrl ? `Open UK sponsorship records: ${workspaceUrl}` : "Open the UK sponsorship workspace in HRMS to review this record.",
      "",
      "This is an automated compliance reminder. The underlying document is stored in the HR-only sponsorship record.",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:28px 12px;background:#080d15;font-family:Arial,Helvetica,sans-serif;color:#e8eef7;line-height:1.6">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:620px;margin:0 auto;border-collapse:separate;border-spacing:0">
          <tr><td style="padding:0 4px 16px">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:38px;height:38px;border-radius:12px;background:#75c7ff;color:#07111d;text-align:center;vertical-align:middle;font-size:19px;font-weight:900">H</td>
              <td style="padding-left:11px"><div style="font-size:15px;font-weight:800;letter-spacing:.02em;color:#f8fbff">HRMS <span style="color:#75c7ff">Platform</span></div><div style="font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#8394aa">People operations, thoughtfully connected</div></td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:30px 28px;background:#111a28;border:1px solid #29384b;border-radius:18px">
            <div style="display:inline-block;padding:5px 9px;border:1px solid #9a7138;border-radius:999px;color:#f0c77e;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">UK sponsorship · expiry reminder</div>
            <h1 style="margin:18px 0 10px;font-size:26px;line-height:1.2;letter-spacing:-.03em;color:#f8fbff">${safeDocumentLabel} expires soon.</h1>
            <p style="margin:0 0 18px;font-size:15px;color:#c1ccda">A document in the UK sponsorship record for <strong style="color:#fff">${safeEmployeeName}</strong> at <strong style="color:#fff">${safeOrganizationName}</strong> is approaching its recorded expiry date.</p>
            <div style="padding:16px;border:1px solid #29384b;border-radius:12px;background:#0b121d">
              <div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Document requiring review</div>
              <div style="margin-top:5px;font-size:17px;font-weight:800;color:#f8fbff">${safeDocumentLabel}</div>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:12px"><tr>
                <td valign="top" style="padding-right:12px"><div style="font-size:10px;color:#8394aa;text-transform:uppercase;letter-spacing:.08em">Employee</div><div style="font-size:13px;color:#d4deeb">${safeEmployeeName} · ${safeEmployeeCode}</div></td>
                <td valign="top"><div style="font-size:10px;color:#8394aa;text-transform:uppercase;letter-spacing:.08em">Expires on</div><div style="font-size:13px;font-weight:700;color:#f0c77e">${safeExpiryText}</div></td>
              </tr></table>
            </div>
            <p style="margin:12px 0 0;font-size:14px;color:#9aa9bb">Please review the current evidence and arrange an updated document before it expires. If a replacement has already been uploaded, confirm that its expiry date is recorded in HRMS.</p>
            ${actionMarkup}
            <p style="margin:16px 0 0;font-size:12px;color:#7f90a6">This reminder is sent to authorized Organization Admin and HR Manager accounts. The underlying evidence remains in the HR-only sponsorship record.</p>
          </td></tr>
          <tr><td style="padding:16px 8px 0;text-align:center;font-size:11px;line-height:1.7;color:#64758c">Sent by HRMS Platform · Automated compliance reminder.</td></tr>
        </table>
      </div>
    `,
  });
}

export async function sendUkSponsorshipEmployeeDocumentExpiryReminderEmail({
  to,
  organizationName,
  employeeName,
  documentLabel,
  expiryDate,
  idempotencyKey,
}: UkSponsorshipEmployeeDocumentExpiryReminderEmail): Promise<void> {
  const normalizedExpiryDate = expiryDate.slice(0, 10);
  const parsedExpiry = new Date(`${normalizedExpiryDate}T00:00:00.000Z`);
  if (
    Number.isNaN(parsedExpiry.getTime()) ||
    !/^\\d{4}-\\d{2}-\\d{2}$/.test(normalizedExpiryDate) ||
    parsedExpiry.toISOString().slice(0, 10) !== normalizedExpiryDate
  ) {
    throw new Error("UK sponsorship employee reminder contains an invalid expiry date.");
  }

  const expiryText = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsedExpiry);
  const safeEmployeeName = escapeHtml(employeeName);
  const safeOrganizationName = escapeHtml(organizationName);
  const safeDocumentLabel = escapeHtml(documentLabel);
  const safeExpiryText = escapeHtml(expiryText);

  await sendConfiguredEmail({
    category: "UK Sponsorship Employee Document Expiry Reminder",
    to,
    subject: `Reminder: Your ${documentLabel} expires on ${expiryText}`,
    idempotencyKey,
    text: [
      `Hello ${employeeName},`,
      "",
      `The ${documentLabel} recorded in your UK sponsorship profile at ${organizationName} is due to expire on ${expiryText}.`,
      "",
      "Please contact your HR team or Organization Admin as soon as possible to arrange the required update or replacement.",
      "",
      "This reminder refers to the expiry date recorded in HRMS. It does not include or attach your document.",
    ].join("\\n"),
    html: `
      <div style="margin:0;padding:28px 12px;background:#080d15;font-family:Arial,Helvetica,sans-serif;color:#e8eef7;line-height:1.6">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:620px;margin:0 auto;border-collapse:separate;border-spacing:0">
          <tr><td style="padding:0 4px 16px">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:38px;height:38px;border-radius:12px;background:#75c7ff;color:#07111d;text-align:center;vertical-align:middle;font-size:19px;font-weight:900">H</td>
              <td style="padding-left:11px"><div style="font-size:15px;font-weight:800;letter-spacing:.02em;color:#f8fbff">HRMS <span style="color:#75c7ff">Platform</span></div><div style="font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#8394aa">People operations, thoughtfully connected</div></td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:30px 28px;background:#111a28;border:1px solid #29384b;border-radius:18px">
            <div style="display:inline-block;padding:5px 9px;border:1px solid #9a7138;border-radius:999px;color:#f0c77e;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">Your document expiry reminder</div>
            <h1 style="margin:18px 0 10px;font-size:26px;line-height:1.2;letter-spacing:-.03em;color:#f8fbff">${safeDocumentLabel} expires soon.</h1>
            <p style="margin:0 0 18px;font-size:15px;color:#c1ccda">Hello <strong style="color:#fff">${safeEmployeeName}</strong>, the following document in your UK sponsorship profile at <strong style="color:#fff">${safeOrganizationName}</strong> is approaching its recorded expiry date.</p>
            <div style="padding:16px;border:1px solid #29384b;border-radius:12px;background:#0b121d">
              <div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Document requiring your attention</div>
              <div style="margin-top:5px;font-size:17px;font-weight:800;color:#f8fbff">${safeDocumentLabel}</div>
              <div style="margin-top:12px;font-size:10px;color:#8394aa;text-transform:uppercase;letter-spacing:.08em">Recorded expiry date</div>
              <div style="margin-top:3px;font-size:16px;font-weight:800;color:#f0c77e">${safeExpiryText}</div>
            </div>
            <p style="margin:18px 0 0;font-size:14px;color:#9aa9bb">Please contact your HR team or Organization Admin as soon as possible to arrange the required update or replacement. Do not wait until the document has expired.</p>
            <p style="margin:18px 0 0;font-size:12px;color:#7f90a6">This reminder uses the expiry date recorded in HRMS. Your document is not attached to this email.</p>
          </td></tr>
          <tr><td style="padding:16px 8px 0;text-align:center;font-size:11px;line-height:1.7;color:#64758c">Sent by HRMS Platform · Automated compliance reminder.</td></tr>
        </table>
      </div>
    `,
  });
}
