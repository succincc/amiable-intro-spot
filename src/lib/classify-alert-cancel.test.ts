// asr/life (audit row D1): "You have cancelled the job alert" is news about a subscription the person
// ended themselves, not about a position: it was read as "the position was withdrawn", which is a
// status-moving reading (the application closed). A position really cancelled is still read as one.
import { describe, expect, it } from "vitest";
import { classifyEmail, rejectionOf } from "@/lib/classify.server";

describe("a cancelled job alert is not a cancelled position", () => {
  const alerts: [string, string][] = [
    ["Job alert cancelled", "You have cancelled the job alert for Store Manager in Newark, NJ. You will no longer receive emails for this search."],
    ["Your job alert has been cancelled", 'Your job alert "Assistant Manager" has been cancelled.'],
    ["You have unsubscribed", "You have cancelled the job alert. To create a new alert visit our careers site."],
    ["Job search agent removed", "Your job search agent for the role of Operations Manager has been canceled at your request."],
    ["Saved search deleted", "Your saved job search was cancelled. You can set up a new job alert at any time."],
  ];
  it.each(alerts)("%s: no rejection, nothing moved", (subject, body) => {
    expect(rejectionOf(subject, body)).toBeNull();
    const c = classifyEmail(subject, body);
    expect(c.category).toBe("other");
  });

  const positions: [string, string][] = [
    ["Update on your application", "The Store Manager position has been cancelled and we are no longer hiring for it."],
    ["Requisition update", "Thank you for applying. This requisition was withdrawn by the hiring team."],
    // Both in one message: the position's own sentence still decides.
    ["Update", "The role you applied for has been cancelled. Your job alert has been cancelled as well."],
    // In one sentence, and after a comma: only the alert's own words are set aside.
    ["Update on your application", "The role you applied for has been cancelled and your job alert has been removed."],
    ["Update on your application", "Your job alert is still active, but the position you applied for has been cancelled."],
    // "Search" as the employer's word for the hiring itself is not an alert.
    ["Update on your application", "The search for this role has been cancelled. Thank you for applying."],
  ];
  it.each(positions)("%s: still the position withdrawn", (subject, body) => {
    expect(rejectionOf(subject, body)?.kind).toBe("position_closed");
    expect(classifyEmail(subject, body).category).toBe("rejection");
  });
});
