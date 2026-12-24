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

type TransactionalEmailLayout = {
  preheader: string;
  eyebrow: string;
  title: string;
  bodyHtml: string;
  footerNote: string;
};

function renderTransactionalEmail({ preheader, eyebrow, title, bodyHtml, footerNote }: TransactionalEmailLayout): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head>
<body style="margin:0;padding:0;background-color:#f3f6fb;font-family:Arial,Helvetica,sans-serif;color:#243247;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}</div>
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#f3f6fb" style="width:100%;border-collapse:collapse;background-color:#f3f6fb;">
    <tr><td align="center" style="padding:34px 14px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;max-width:620px;border-collapse:separate;border-spacing:0;">
        <tr><td style="padding:0 4px 20px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
            <td width="42" height="42" align="center" valign="middle" bgcolor="#173b68" style="width:42px;height:42px;border-radius:11px;background-color:#173b68;color:#ffffff;font-size:20px;font-weight:800;">H</td>
            <td style="padding-left:12px;">
              <div style="font-size:16px;font-weight:800;line-height:1.25;letter-spacing:.01em;color:#142b47;">HRMS <span style="color:#2563a6;">Platform</span></div>
              <div style="margin-top:3px;font-size:11px;line-height:1.4;color:#708097;">People Operations, Connected</div>
            </td>
          </tr></table>
        </td></tr>
        <tr><td bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid #e1e8f0;border-radius:16px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border-collapse:collapse;"><tr><td style="padding:34px 36px 32px;">
            <div style="display:inline-block;padding:6px 10px;border:1px solid #d8e6f5;border-radius:999px;background-color:#f1f6fc;color:#315f91;font-size:11px;font-weight:700;line-height:1.3;letter-spacing:.04em;">${escapeHtml(eyebrow)}</div>
            <h1 style="margin:18px 0 13px;color:#142b47;font-size:27px;line-height:1.25;font-weight:750;letter-spacing:-.025em;">${escapeHtml(title)}</h1>
            ${bodyHtml}
          </td></tr></table>
        </td></tr>
        <tr><td align="center" style="padding:19px 12px 0;color:#7b8798;font-size:11px;line-height:1.65;">
          <div style="font-weight:700;color:#596a80;">HRMS Platform</div>
          <div style="margin-top:3px;">${escapeHtml(footerNote)}</div>
          <div style="margin-top:5px;">This is an automated message. Please do not reply to this email.</div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

function renderEmailButton(url: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 22px;border-collapse:separate;border-spacing:0;"><tr><td align="center" bgcolor="#1d5fa8" style="border-radius:8px;background-color:#1d5fa8;"><a href="${url}" style="display:inline-block;padding:14px 23px;border:1px solid #1d5fa8;border-radius:8px;color:#ffffff;text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.3;font-weight:700;">${escapeHtml(label)}</a></td></tr></table>`;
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
    html: renderTransactionalEmail({
      preheader: "Your organization workspace invitation is ready.",
      eyebrow: "Organization Administrator Invitation",
      title: "You’re invited to your workspace.",
      footerNote: "Automated organization invitation.",
      bodyHtml: '<p style="margin:0 0 13px;color:#40516a;font-size:15px;line-height:1.7;">You have been invited to administer <strong style="color:#142b47;">${safeOrganizationName}</strong> on HRMS Platform.</p>' +
        '<p style="margin:0;color:#596b82;font-size:14px;line-height:1.7;">Accept your invitation to set up your account and access your organization workspace.</p>' +
        renderEmailButton(safeInvitationUrl, "Accept Invitation") +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#f5f8fc" style="width:100%;border:1px solid #e2e9f1;border-radius:10px;background-color:#f5f8fc;"><tr><td style="padding:14px 16px;"><div style="color:#687991;font-size:11px;font-weight:700;line-height:1.4;letter-spacing:.04em;">INVITATION EXPIRES</div><div style="margin-top:5px;color:#243b57;font-size:14px;font-weight:700;line-height:1.5;">${escapeHtml(expiryText)}</div></td></tr></table>' +
        '<p style="margin:19px 0 0;color:#718096;font-size:12px;line-height:1.65;">If you were not expecting this invitation, you can safely ignore this email. For security, do not forward your invitation link.</p>',
    }),,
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
    html: renderTransactionalEmail({
      preheader: "You have been invited to join your organization’s HRMS workspace.",
      eyebrow: "${safeWorkforceRole} Invitation",
      title: "Welcome to ${safeOrganizationName}.",
      footerNote: "Automated workforce invitation.",
      bodyHtml: '<p style="margin:0 0 15px;color:#40516a;font-size:15px;line-height:1.7;">Hello <strong style="color:#142b47;">${safeEmployeeName}</strong>, you have been invited to join your organization’s HRMS workspace.</p>' +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#f5f8fc" style="width:100%;border:1px solid #e2e9f1;border-radius:10px;background-color:#f5f8fc;"><tr><td style="padding:14px 16px;"><div style="color:#687991;font-size:11px;font-weight:700;line-height:1.4;letter-spacing:.04em;">YOUR ASSIGNED ROLE</div><div style="margin-top:5px;color:#243b57;font-size:15px;font-weight:700;line-height:1.5;">${safeWorkforceRole}</div></td></tr></table>' +
        '<p style="margin:17px 0 0;color:#596b82;font-size:14px;line-height:1.7;">Accept this invitation and set up your account to access your ${safeWorkforceRole} workspace.</p>' +
        renderEmailButton(safeInvitationUrl, "Accept Invitation") +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#f5f8fc" style="width:100%;border:1px solid #e2e9f1;border-radius:10px;background-color:#f5f8fc;"><tr><td style="padding:14px 16px;"><div style="color:#687991;font-size:11px;font-weight:700;line-height:1.4;letter-spacing:.04em;">INVITATION EXPIRES</div><div style="margin-top:5px;color:#243b57;font-size:14px;font-weight:700;line-height:1.5;">${escapeHtml(expiryText)}</div></td></tr></table>' +
        '<p style="margin:19px 0 0;color:#718096;font-size:12px;line-height:1.65;">If you were not expecting this invitation, you can safely ignore this email. For security, do not forward your invitation link.</p>',
    }),,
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
    html: renderTransactionalEmail({
      preheader: "Use the secure link to reset your HRMS Platform password.",
      eyebrow: "Account Security",
      title: "Reset your password.",
      footerNote: "Automated account security notification.",
      bodyHtml: '<p style="margin:0 0 16px;color:#40516a;font-size:15px;line-height:1.7;">We received a request to reset the password for your HRMS Platform account.</p>' +
        '<div style="margin:0 0 19px;padding:13px 15px;border:1px solid #e2e9f1;border-radius:10px;background-color:#f5f8fc;color:#40516a;font-size:13px;line-height:1.6;">${safeAccountDescription}</div>' +
        '<p style="margin:0;color:#596b82;font-size:14px;line-height:1.7;">Use the secure button below to choose a new password. If you did not request this, you can safely ignore this email.</p>' +
        renderEmailButton(safeResetUrl, "Reset Password") +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#f5f8fc" style="width:100%;border:1px solid #e2e9f1;border-radius:10px;background-color:#f5f8fc;"><tr><td style="padding:14px 16px;"><div style="color:#687991;font-size:11px;font-weight:700;line-height:1.4;letter-spacing:.04em;">RESET LINK EXPIRES</div><div style="margin-top:5px;color:#243b57;font-size:14px;font-weight:700;line-height:1.5;">${escapeHtml(expiryText)}</div></td></tr></table>' +
        '<p style="margin:19px 0 0;color:#718096;font-size:12px;line-height:1.65;">For your security, never forward this link. Your password will not change unless the link is used.</p>',
    }),,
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
    html: renderTransactionalEmail({
      preheader: "A security update has been recorded for your HRMS Platform account.",
      eyebrow: "Security Notification",
      title: "Your password was ${actionText}.",
      footerNote: "Automated account security notification.",
      bodyHtml: '<p style="margin:0 0 16px;color:#40516a;font-size:15px;line-height:1.7;">The password for your HRMS Platform account was ${actionText} successfully.</p>' +
        '<div style="margin:0 0 18px;padding:13px 15px;border:1px solid #e2e9f1;border-radius:10px;background-color:#f5f8fc;color:#40516a;font-size:13px;line-height:1.6;">${safeAccountDescription}</div>' +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#f5f8fc" style="width:100%;border:1px solid #e2e9f1;border-radius:10px;background-color:#f5f8fc;"><tr><td style="padding:14px 16px;"><div style="color:#687991;font-size:11px;font-weight:700;line-height:1.4;letter-spacing:.04em;">CHANGE RECORDED</div><div style="margin-top:5px;color:#243b57;font-size:14px;font-weight:700;line-height:1.5;">${escapeHtml(changedAtText)}</div></td></tr></table>' +
        '<p style="margin:18px 0;color:#596b82;font-size:14px;line-height:1.7;">If you made this change, no further action is required.</p>' +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#fff7ed" style="width:100%;border:1px solid #fed7aa;border-radius:10px;background-color:#fff7ed;"><tr><td style="padding:15px 16px;"><div style="color:#9a3412;font-size:13px;font-weight:700;line-height:1.5;">Didn’t change your password?</div><p style="margin:6px 0 0;color:#7c3b24;font-size:13px;line-height:1.65;">${safeContactInstruction}</p></td></tr></table>' +
        '<p style="margin:18px 0 0;color:#718096;font-size:12px;line-height:1.65;">For your security, this notification never includes your password.</p>',
    }),,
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
    html: renderTransactionalEmail({
      preheader: "${safeDocumentLabel} for ${safeEmployeeName} is approaching its recorded expiry date.",
      eyebrow: "UK Sponsorship · Expiry Reminder",
      title: "${safeDocumentLabel} expires soon.",
      footerNote: "Automated sponsorship compliance reminder.",
      bodyHtml: '<p style="margin:0 0 18px;color:#40516a;font-size:15px;line-height:1.7;">A document in the UK sponsorship record for <strong style="color:#142b47;">${safeEmployeeName}</strong> at <strong style="color:#142b47;">${safeOrganizationName}</strong> is approaching its recorded expiry date.</p>' +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#fffaf0" style="width:100%;border:1px solid #f1dfb7;border-radius:10px;background-color:#fffaf0;"><tr><td style="padding:16px;"><div style="color:#8a6a32;font-size:11px;font-weight:700;line-height:1.4;letter-spacing:.04em;">DOCUMENT REQUIRING REVIEW</div><div style="margin-top:5px;color:#243b57;font-size:17px;font-weight:700;line-height:1.4;">${safeDocumentLabel}</div><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;margin-top:14px;"><tr><td valign="top" width="55%" style="padding-right:12px;"><div style="color:#708097;font-size:11px;line-height:1.4;">EMPLOYEE</div><div style="margin-top:4px;color:#40516a;font-size:13px;line-height:1.5;">${safeEmployeeName} · ${safeEmployeeCode}</div></td><td valign="top"><div style="color:#708097;font-size:11px;line-height:1.4;">EXPIRES ON</div><div style="margin-top:4px;color:#9a5a0a;font-size:14px;font-weight:700;line-height:1.5;">${safeExpiryText}</div></td></tr></table></td></tr></table>' +
        '<p style="margin:18px 0 0;color:#596b82;font-size:14px;line-height:1.7;">Please review the current evidence and arrange an updated document before it expires. If a replacement has already been uploaded, confirm that its expiry date is recorded in HRMS.</p>' +
        '${actionMarkup}' +
        '<p style="margin:18px 0 0;color:#718096;font-size:12px;line-height:1.65;">This reminder is sent to authorized Organization Admin and HR Manager accounts. The underlying evidence remains in the HR-only sponsorship record.</p>',
    }),,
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
    !/^\d{4}-\d{2}-\d{2}$/.test(normalizedExpiryDate) ||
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
    ].join("\n"),
    html: renderTransactionalEmail({
      preheader: "Your ${safeDocumentLabel} is approaching its recorded expiry date.",
      eyebrow: "UK Sponsorship · Document Reminder",
      title: "Your ${safeDocumentLabel} expires soon.",
      footerNote: "Automated sponsorship compliance reminder.",
      bodyHtml: '<p style="margin:0 0 18px;color:#40516a;font-size:15px;line-height:1.7;">Hello <strong style="color:#142b47;">${safeEmployeeName}</strong>, the following document in your UK sponsorship profile at <strong style="color:#142b47;">${safeOrganizationName}</strong> is approaching its recorded expiry date.</p>' +
        '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#fffaf0" style="width:100%;border:1px solid #f1dfb7;border-radius:10px;background-color:#fffaf0;"><tr><td style="padding:16px;"><div style="color:#8a6a32;font-size:11px;font-weight:700;line-height:1.4;letter-spacing:.04em;">DOCUMENT REQUIRING YOUR ATTENTION</div><div style="margin-top:5px;color:#243b57;font-size:17px;font-weight:700;line-height:1.4;">${safeDocumentLabel}</div><div style="margin-top:14px;color:#708097;font-size:11px;line-height:1.4;">RECORDED EXPIRY DATE</div><div style="margin-top:4px;color:#9a5a0a;font-size:16px;font-weight:700;line-height:1.5;">${safeExpiryText}</div></td></tr></table>' +
        '<p style="margin:18px 0 0;color:#596b82;font-size:14px;line-height:1.7;">Please contact your HR team or Organization Admin as soon as possible to arrange the required update or replacement. Do not wait until the document has expired.</p>' +
        '<p style="margin:18px 0 0;color:#718096;font-size:12px;line-height:1.65;">This reminder uses the expiry date recorded in HRMS. Your document is not attached to this email.</p>',
    }),,
  });
}
