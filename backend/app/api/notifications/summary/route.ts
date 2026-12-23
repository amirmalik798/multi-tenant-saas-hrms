import { connection, NextResponse } from "next/server";
import { pool } from "../../../../lib/db";
import { getTenantPermissionActor, hasTenantPermission } from "../../../../lib/permissions";
import { organizationIsActive } from "../../../../lib/schedule-utils";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store, max-age=0", Pragma: "no-cache", Expires: "0", "X-Content-Type-Options": "nosniff" } });
}

export async function GET(request: Request) {
  // This authenticated endpoint must run per request. Keep the
  // prerender boundary outside the handler try/catch so Next.js
  // does not cache a build-time authentication error response.
  await connection();
  try {
    const actor = await getTenantPermissionActor();
    if (!actor) return json({ message: "Authentication required" }, 401);
    if (!(await organizationIsActive(pool, actor.organizationId))) return json({ message: "This organization is not active" }, 403);

    const isEmployee = actor.kind === "ORGANIZATION_USER" && actor.roleName === "EMPLOYEE";
    const isDepartmentManager = actor.kind === "ORGANIZATION_USER" && actor.roleName === "DEPARTMENT_MANAGER";
    const isOrganizationAdmin = actor.kind === "ORGANIZATION_ADMIN";
    const isHrManager = actor.kind === "ORGANIZATION_USER" && actor.roleName === "HR_MANAGER";
    if (!isEmployee && !isDepartmentManager && !isHrManager && !isOrganizationAdmin) return json({ message: "You do not have permission to view alerts" }, 403);

    // My Day is a personal workspace for every workforce role. A manager's
    // default notification feed remains team/organization-scoped for review
    // workflows, while scope=self must count only the authenticated employee's
    // own requests. Employees are always self-scoped.
    const requestedSelfScope = new URL(request.url).searchParams.get("scope") === "self";
    const selfScope = actor.kind === "ORGANIZATION_USER" &&
      (isEmployee || ((isDepartmentManager || isHrManager) && requestedSelfScope));

    let unreadMessages = 0;
    try {
      const messagesResult = await pool.query(
        `SELECT COUNT(*)::int AS count
         FROM public.workforce_messages m
         JOIN public.workforce_conversations c
           ON c.id = m.conversation_id AND c.organization_id = m.organization_id
         WHERE c.organization_id = $1::uuid
           AND (c.created_by_user_id = $2::uuid OR c.recipient_user_id = $2::uuid)
           AND m.sender_user_id <> $2::uuid
           AND m.read_at IS NULL`,
        [actor.organizationId, actor.userId],
      );
      unreadMessages = Number(messagesResult.rows[0]?.count ?? 0);
    } catch (error) {
      // This alert remains optional until the communications migration is applied.
      console.warn("Unread communication alert unavailable:", error);
    }

    const values: unknown[] = [actor.organizationId];
    let employeeScope = "";
    if (actor.kind === "ORGANIZATION_USER" && selfScope) {
      if (!actor.employeeId) return json({ message: "A linked employee record is required for personal alerts" }, 403);
      values.push(actor.employeeId);
      employeeScope = " AND r.employee_id = $" + values.length + "::uuid";
    } else if (actor.kind === "ORGANIZATION_USER" && isDepartmentManager) {
      values.push(actor.employeeId);
      const idParam = "$" + values.length + "::uuid";
      employeeScope = " AND r.employee_id <> " + idParam +
        " AND EXISTS (SELECT 1 FROM public.employees scoped_employee " +
        "JOIN public.departments scoped_department ON scoped_department.id = scoped_employee.department_id " +
        "AND scoped_department.organization_id = scoped_employee.organization_id " +
        "WHERE scoped_employee.id = r.employee_id " +
        "AND scoped_employee.organization_id = r.organization_id " +
        "AND scoped_department.manager_id = " + idParam + ")";
    }

    const correctionResult = await pool.query(
      `SELECT COUNT(*)::int AS count FROM public.attendance_correction_requests r WHERE r.organization_id = $1::uuid AND r.status = 'PENDING'${employeeScope}`,
      values,
    );
    const overtimeResult = await pool.query(
      `SELECT COUNT(*)::int AS count FROM public.attendance_overtime_requests r WHERE r.organization_id = $1::uuid AND r.status = 'PENDING'${employeeScope}`,
      values,
    );

    const leaveValues: unknown[] = [actor.organizationId];
    let leaveScope = "";
    if (actor.kind === "ORGANIZATION_USER" && selfScope) {
      if (!actor.employeeId) return json({ message: "A linked employee record is required for personal leave alerts" }, 403);
      leaveValues.push(actor.employeeId);
      leaveScope = " AND r.employee_id = $" + leaveValues.length + "::uuid";
    } else if (actor.kind === "ORGANIZATION_USER" && isHrManager) {
      // Preserve HR's existing personal leave-alert behavior outside My Day.
      leaveValues.push(actor.employeeId);
      leaveScope = " AND r.employee_id = $" + leaveValues.length + "::uuid";
    } else if (actor.kind === "ORGANIZATION_USER" && isDepartmentManager) {
      leaveValues.push(actor.employeeId);
      const idParam = "$" + leaveValues.length + "::uuid";
      leaveScope = " AND r.employee_id <> " + idParam +
        " AND EXISTS (SELECT 1 FROM public.employees le " +
        "JOIN public.departments ld ON ld.id = le.department_id AND ld.organization_id = le.organization_id " +
        "JOIN public.roles lr ON lr.id = le.workforce_role_id AND lr.organization_id = le.organization_id " +
        "WHERE le.id = r.employee_id AND le.organization_id = r.organization_id " +
        "AND ld.manager_id = " + idParam +
        " AND regexp_replace(UPPER(lr.name), '[^A-Z0-9]+', '_', 'g') NOT LIKE 'HR_MANAGER%' " +
        "AND regexp_replace(UPPER(lr.name), '[^A-Z0-9]+', '_', 'g') NOT LIKE 'HRMANAGER%')";
    }
    const leaveResult = await pool.query(
      `SELECT COUNT(*)::int AS count FROM public.leave_requests r WHERE r.organization_id = $1::uuid AND r.status = 'PENDING'${leaveScope}`,
      leaveValues,
    );
    let recentLeaveDecisions = 0;
    if (actor.kind === "ORGANIZATION_USER" && (isEmployee || isHrManager || (isDepartmentManager && selfScope))) {
      const decisions = await pool.query(
        `SELECT COUNT(*)::int AS count FROM public.leave_requests r WHERE r.organization_id = $1::uuid AND r.employee_id = $2::uuid AND r.status IN ('APPROVED', 'REJECTED') AND r.decision_at >= now() - interval '7 days'`,
        [actor.organizationId, actor.employeeId],
      );
      recentLeaveDecisions = Number(decisions.rows[0]?.count ?? 0);
    }

    let unpaidSalaryPayments = 0;
    if ((isHrManager || isOrganizationAdmin) && !selfScope) {
      try {
        const salaryResult = await pool.query(
          `SELECT COUNT(*)::int AS count
           FROM public.monthly_salary_payments p
           LEFT JOIN public.organization_settings os ON os.organization_id = p.organization_id
           WHERE p.organization_id = $1::uuid
             AND p.status = 'UNPAID'
             AND p.pay_month = date_trunc('month', (now() AT TIME ZONE COALESCE(NULLIF(os.time_zone, ''), 'Africa/Kigali'))::date)::date`,
          [actor.organizationId],
        );
        unpaidSalaryPayments = Number(salaryResult.rows[0]?.count ?? 0);
      } catch (error) {
        // Salary tracking is an optional migration for deployments that have not enabled payroll yet.
        console.warn("Salary alert count unavailable:", error);
      }
    }

    let ukSponsorshipExpiryCount = 0;
    const canViewUkSponsorship = isOrganizationAdmin ||
      (isHrManager && (hasTenantPermission(actor, "employee.view") || hasTenantPermission(actor, "employee.update")));
    if (canViewUkSponsorship && !selfScope) {
      try {
        const expiryResult = await pool.query(
          "SELECT COUNT(DISTINCT e.id)::int AS count " +
          "FROM public.employees AS e " +
          "LEFT JOIN public.employee_uk_sponsorship AS s ON s.organization_id = e.organization_id AND s.employee_id = e.id " +
          "LEFT JOIN LATERAL (" +
          "  SELECT d.document_type, d.effective_to " +
          "  FROM public.employee_documents AS d " +
          "  WHERE d.organization_id = e.organization_id AND d.employee_id = e.id " +
          "    AND d.is_current IS TRUE " +
          "    AND d.document_type IN ('UK_NATIONALITY_EVIDENCE', 'UK_PASSPORT', 'UK_VISA', 'UK_CERTIFICATE_OF_SPONSORSHIP', 'UK_RIGHT_TO_WORK', 'UK_JOB_CONTRACT')" +
          ") AS document_expiry ON TRUE " +
          "CROSS JOIN LATERAL (" +
          "  SELECT (NOW() AT TIME ZONE COALESCE((SELECT NULLIF(os.time_zone, '') FROM public.organization_settings AS os WHERE os.organization_id = $1::uuid), 'Africa/Kigali'))::date AS today" +
          ") AS organization_clock " +
          "WHERE e.organization_id = $1::uuid " +
          "  AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb') " +
          "  AND ( " +
          "    (document_expiry.effective_to IS NOT NULL AND document_expiry.effective_to <= organization_clock.today + 90) " +
          "    OR (document_expiry.document_type = 'UK_PASSPORT' AND s.passport_expiry_date IS NOT NULL AND s.passport_expiry_date <= organization_clock.today + 90) " +
          "    OR (document_expiry.document_type = 'UK_VISA' AND s.visa_expiry_date IS NOT NULL AND s.visa_expiry_date <= organization_clock.today + 90) " +
          "  )",
          [actor.organizationId],
        );
        ukSponsorshipExpiryCount = Number(expiryResult.rows[0]?.count ?? 0);
      } catch (error) {
        console.warn("UK sponsorship expiry alert unavailable:", error);
      }
    }
    const corrections = Number(correctionResult.rows[0]?.count ?? 0);
    const overtime = Number(overtimeResult.rows[0]?.count ?? 0);
    const leave = Number(leaveResult.rows[0]?.count ?? 0);
    const alerts = [] as { id: string; title: string; count: number; href: string; tone: "warning" | "info" }[];
    const personalWorkforceView = selfScope && actor.kind === "ORGANIZATION_USER";
    const personalRequestsHref = isEmployee ? "/employee/requests" : isHrManager ? "/hr/requests" : "/dm/requests";
    const personalLeaveHref = isEmployee ? "/employee/leave" : isHrManager ? "/hr/modules/leave" : "/dm/leave";
    if (ukSponsorshipExpiryCount > 0) alerts.push({ id: "uk-sponsorship-expiry", title: "UK sponsorship documents expired or due within 90 days", count: ukSponsorshipExpiryCount, href: isOrganizationAdmin ? "/org/uk-sponsorship" : "/hr/uk-sponsorship", tone: "warning" });
    if (corrections > 0) alerts.push({ id: "corrections", title: isEmployee || personalWorkforceView ? "Your correction requests awaiting review" : isOrganizationAdmin ? "Attendance corrections awaiting your review" : "Attendance corrections awaiting review", count: corrections, href: isEmployee ? "/employee/requests" : personalWorkforceView ? personalRequestsHref : isOrganizationAdmin ? "/org/attendance?section=corrections" : isHrManager ? "/hr/work-queue" : "/dm/reviews", tone: "warning" });
    if (overtime > 0) alerts.push({ id: "overtime", title: isEmployee || personalWorkforceView ? "Your overtime requests awaiting review" : isOrganizationAdmin ? "Overtime requests awaiting your review" : "Overtime requests awaiting review", count: overtime, href: isEmployee ? "/employee/requests" : personalWorkforceView ? personalRequestsHref : isOrganizationAdmin ? "/org/attendance?section=overtime" : isHrManager ? "/hr/work-queue" : "/dm/reviews", tone: "warning" });
    if (leave > 0) {
      if (isOrganizationAdmin) alerts.push({ id: "leave", title: "Leave requests awaiting review", count: leave, href: "/org/leave", tone: "warning" });
      else if (isEmployee || isHrManager || personalWorkforceView) alerts.push({ id: "leave", title: "Your leave requests awaiting review", count: leave, href: personalLeaveHref, tone: "warning" });
      else if (isDepartmentManager) alerts.push({ id: "leave", title: "Leave requests awaiting review", count: leave, href: "/dm/leave", tone: "warning" });
    }
    if (recentLeaveDecisions > 0 && (isEmployee || isHrManager || personalWorkforceView)) alerts.push({ id: "leave-decisions", title: "Your leave requests recently approved or declined", count: recentLeaveDecisions, href: personalLeaveHref, tone: "info" });
    if (unpaidSalaryPayments > 0) alerts.push({ id: "salary", title: "Unpaid salary records for this month", count: unpaidSalaryPayments, href: isOrganizationAdmin ? "/org/payroll" : "/hr/modules/payroll", tone: "info" });
    if (unreadMessages > 0) alerts.push({ id: "messages", title: "Unread messages", count: unreadMessages, href: isEmployee ? "/employee/communications" : isDepartmentManager ? "/dm/communications" : isHrManager ? "/hr/communications" : "/org/communications", tone: "info" });

    return json({ status: "ok", alerts, total: alerts.reduce((sum, item) => sum + item.count, 0), unreadMessages, checkedAt: new Date().toISOString() });
  } catch (error) {
    console.error("Failed to load attendance alerts:", error);
    return json({ message: "Unable to load alerts" }, 500);
  }
}
