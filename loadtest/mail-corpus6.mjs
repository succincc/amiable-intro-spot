// SIXTH HELD-OUT SET (H6) of FICTIONAL recruitment mail, written on 1 Dec
// 2026 (Operation Apex, agent REC) after every fix H5 led to. Committed
// before any reader read it: its FIRST reading is the generalisation figure
// of the lifecycle reader as it stands (interview invitations, rejections,
// offers, and the deadline a message sets), per class, precision and recall
// with 95% Wilson intervals (docs/completion/apx-rec.md).
//
// Every employer, role, person, address, code and number is made up; no line
// was copied from anybody's mailbox. Same labels as loadtest/mail-corpus.mjs.
// The fourth field says whether the message sets a time by which the reader
// must act (1) or not (0): the deadline reader's own label.

const CO = ["Quarry Lane Dental", "Ridgeback Outfitters", "Saltmarsh Shipping", "Thornbury Clinic", "Umberwood Schools", "Vantage Peak Hotels", "Willowmere Bank", "Yarrow Street Bakery", "Zinnia Software", "Ashgrove Utilities"];
const ROLE = ["Dental Hygienist", "Store Manager", "Freight Coordinator", "Medical Scribe", "Paraprofessional", "Front Desk Agent", "Teller Supervisor", "Pastry Cook", "QA Analyst", "Meter Technician"];

const H6 = [
  // ---- rejections ----
  ["rejection", "Update regarding your application", "Hi Alex,\n\nThank you for considering {co}. We have reviewed your application for {role} and have decided to pursue other applicants at this time.\n\nWarm regards,\nThe Hiring Team", 0],
  ["rejection", "{role} position", "Dear Alex, we appreciate your interest in the {role} position. Unfortunately we will not be moving your application to the next round. We wish you success in your career.", 0],
  ["rejection", "Thanks from {co}", "Hi Alex, thanks for taking the time to apply. After much deliberation, we've decided you're not the right fit for this particular role. Please don't let this discourage you from applying again.", 0],
  ["rejection", "Re: our conversation last week", "Hi Alex, it was a pleasure speaking with you. I wanted to let you know the team has decided to move forward with someone else for the {role} opening. Thank you for your time.", 0],
  ["rejection", "Application for {role} - outcome", "Dear Alex,\n\nWe regret that we are unable to progress your application further. The standard of applicants was very high.\n\nRegards,\nRecruitment", 0],
  ["rejection", "Your {co} application", "Alex, thank you for your application. Your profile was reviewed carefully, but we have selected candidates whose background aligns more closely with the requirements of the role.", 0],
  ["rejection", "Decision on {role}", "Hello Alex,\n\nFollowing your interview, we have made the difficult decision not to extend an offer. We were impressed by your enthusiasm and thank you for your time.\n\nBest,\n{co}", 0],
  ["rejection", "No longer under consideration", "Hi Alex, this note is to let you know your application for {role} is no longer under consideration. We appreciate your interest in joining {co}.", 0],
  ["rejection", "Re: Panel interview", "Hi Alex, thank you for meeting with our panel. While your experience is impressive, we've chosen a candidate whose skills more closely match the position. Best wishes.", 0],
  ["rejection", "{co} careers: application update", "Dear Applicant,\n\nThank you for applying for {role}. We have decided not to proceed with your application. This is an automated message; please do not reply.", 0],
  ["rejection", "Your recent application", "Hi Alex, thanks for applying to {co}. Sadly we won't be able to offer you an interview for {role}. We'll keep your resume on file should something suitable come up.", 0],
  ["rejection", "Regarding your interest in {role}", "Hello Alex, after a thorough review, we are unable to offer you the position. Thank you for the time and effort you invested in the process.", 0],
  ["rejection", "We've made a decision", "Hi Alex, thank you for interviewing with us for {role}. We have decided to proceed with another candidate. We truly appreciated getting to know you.", 0],
  ["rejection", "Application status: not selected", "Your application for the {role} role at {co} has been reviewed. You have not been selected to continue in the process. Thank you for your interest.", 0],
  ["rejection", "Re: {role} - next steps", "Hi Alex, I'm sorry to share that we will not be moving forward with your candidacy. The hiring manager went with an applicant who has more direct experience. Thank you again.", 0],
  ["rejection", "Your application with {co}", "Dear Alex,\n\nWe have received a large number of applications and, after careful review, regret to advise that you were unsuccessful on this occasion.\n\nThe People Team", 0],
  ["rejection", "Thank you for interviewing", "Alex, thanks for coming in to meet the team. We have decided not to move forward and have offered the role to another candidate. We wish you all the best.", 0],
  ["rejection", "{role} hiring update", "Hi Alex, quick update: we've decided to go in a different direction for the {role} role and won't be continuing with your application. Thanks for your patience.", 0],
  // ---- position closed ----
  ["position_closed", "{role} requisition closed", "Hi Alex, thank you for applying. The {role} requisition has been closed and the position will not be filled at this time. We encourage you to apply to other openings.", 0],
  ["position_closed", "Position on hold", "Dear Alex, due to a change in business needs, the {role} position has been put on hold indefinitely and we are no longer reviewing applications. Thank you for your interest.", 0],
  ["position_closed", "Update: {role} opening withdrawn", "Hello Alex, we wanted to let you know that {co} has withdrawn the {role} opening due to budget changes. We appreciate your application.", 0],
  ["position_closed", "The {role} job has been cancelled", "Hi Alex, the {role} job you applied for has been cancelled. No further action is needed on your part. Thank you.", 0],
  // ---- receipts ----
  ["receipt", "Application received: {role}", "Hi Alex, we've received your application for {role} at {co}. Our team will review it and contact you if your qualifications match our needs.", 0],
  ["receipt", "Thank you for your application", "Dear Alex,\n\nThis email confirms that your application for {role} was submitted successfully. You can track its status in your candidate profile.\n\n{co} Talent", 0],
  ["receipt", "We got your application!", "Thanks for applying to {co}, Alex! Your application for {role} is in. We review every application and will be in touch if there's a match.", 0],
  ["receipt", "Confirmation of your submission", "Hello Alex, your submission for the {role} position has been received. Please allow two to three weeks for our recruiters to review it.", 0],
  ["receipt", "{co}: application confirmation", "Alex, we confirm receipt of your application for {role}. Reference number 48213. No further action is required at this time.", 0],
  ["receipt", "Your application is complete", "Hi Alex, your application to {co} for {role} is complete. If you are selected for an interview, a member of our team will reach out.", 0],
  ["receipt", "Thanks for applying to {role}", "Hi Alex,\n\nThank you for your interest in {co}. We have received your application and it is now being reviewed by our recruitment team.\n\nBest regards", 0],
  ["receipt", "Application submitted", "Your application for {role} (job ID 77310) has been submitted. You'll receive an email if your status changes.", 0],
  // ---- status updates ----
  ["status_update", "Your application is under review", "Hi Alex, just a quick note to let you know your application for {role} is now being reviewed by the hiring manager. We'll be in touch soon.", 0],
  ["status_update", "{role}: still reviewing", "Hi Alex, thanks for your patience. We're still reviewing applications for {role} and expect to make decisions in the next couple of weeks.", 0],
  ["status_update", "Application moved forward", "Good news, Alex: your application for {role} has moved to the next stage of review. A recruiter will reach out if we need anything else.", 0],
  ["status_update", "Hiring timeline update", "Hello Alex, the hiring timeline for {role} has been extended because of the holidays. Your application remains active and we'll update you in January.", 0],
  ["status_update", "Reference check complete", "Hi Alex, we've completed your reference checks for the {role} role. Thank you for your patience while we finalize our decision.", 0],
  ["status_update", "Your application status has changed", "Hi Alex, the status of your application for {role} at {co} has changed to 'In Review'. Log in to your candidate portal to see details.", 0],
  // ---- interviews ----
  ["interview", "Interview request: {role}", "Hi Alex,\n\nThank you for applying to {co}. We'd like to invite you to interview for the {role} position. Please use the link below to choose a time that suits you.\n\nBest,\nRecruiting", 0],
  ["interview", "Let's schedule a phone screen", "Hi Alex, I reviewed your application for {role} and would love to set up a 20-minute phone screen. Are you available Thursday or Friday afternoon?", 0],
  ["interview", "Invitation to interview - {co}", "Dear Alex,\n\nWe are pleased to invite you to an in-person interview for the {role} role on Monday, December 8 at 10:00 AM at our main office. Please confirm your attendance by replying to this email by Friday.\n\nRegards", 1],
  ["interview", "Next step: video interview with the hiring manager", "Hi Alex, congratulations on moving forward! The next step is a 45-minute video interview with the hiring manager over Zoom. Please book a slot using the scheduling link within the next 3 days.", 1],
  ["interview", "{role} - interview availability", "Hello Alex, we'd like to meet with you to discuss the {role} opportunity. Could you send me your availability for next week?", 0],
  ["interview", "Your interview is confirmed", "Hi Alex, your interview for {role} is confirmed for Wednesday at 2:30 PM with Jordan Ellery. A calendar invitation is attached.", 0],
  ["interview", "Second round interview", "Hi Alex, thank you for a great first conversation! We'd like to invite you to a second-round interview with the team. Please let us know which of the following times work best.", 0],
  ["interview", "Schedule your interview with {co}", "Alex, you've been selected to interview for {role}. Click here to schedule your interview. Interview slots fill quickly, so please schedule before Tuesday at 5 PM.", 1],
  ["interview", "Re: {role} application", "Hi Alex, thanks for applying! We'd love to chat more. Would you be available for a quick call tomorrow at 11 AM or 3 PM?", 0],
  ["interview", "Final interview invitation", "Dear Alex,\n\nWe are delighted to invite you to a final interview with our director for the {role} position. The interview will last approximately one hour.\n\nKind regards,\n{co}", 0],
  ["interview", "Interview rescheduled", "Hi Alex, our hiring manager had a conflict, so your interview for {role} has been rescheduled to Thursday at 9:00 AM. Same video link as before.", 0],
  ["interview", "Meet the team - {role}", "Hi Alex, we enjoyed reviewing your application and would like to invite you to an interview with our store team. Please reply with a few times that work for you this week.", 0],
  ["interview", "Phone interview for {role}", "Hello Alex, I'm the recruiter for the {role} position. I'd like to schedule a phone interview with you. Please choose a time in my calendar.", 0],
  ["interview", "Working interview", "Hi Alex, as the next step for {role}, we'd like you to come in for a paid working interview this Saturday from 8 AM to noon. Let me know if that works.", 0],
  // ---- recruiter inquiries ----
  ["recruiter_inquiry", "Opportunity at a growing fintech", "Hi Alex, I came across your profile and think you could be a great fit for a QA Analyst role with one of my clients. Would you be open to a quick conversation?", 0],
  ["recruiter_inquiry", "Are you open to new roles?", "Hello Alex, I'm a recruiter at {co}. We're building out our team and your background caught my eye. Let me know if you're interested in learning more.", 0],
  ["recruiter_inquiry", "Store Manager opportunity", "Hi Alex, I'm reaching out about a Store Manager position I'm recruiting for in your area. If this sounds interesting, I'd be happy to share details.", 0],
  // ---- assessments ----
  ["assessment", "Complete your skills assessment", "Hi Alex, thanks for applying for {role}. The next step is a short online skills assessment. Please complete it within 5 days of receiving this email.", 1],
  ["assessment", "HackerRank challenge for {role}", "Hello Alex, you've been invited to a HackerRank coding challenge for the {role} position at {co}. The link expires in 72 hours.", 1],
  ["assessment", "Pre-employment assessment", "Dear Alex,\n\nAs part of the hiring process for {role}, please complete the attached pre-employment assessment by Friday at 5 PM.\n\nThank you", 1],
  ["assessment", "Your work sample task", "Hi Alex, please find the work sample task for {role} attached. We expect it to take about two hours. Send it back to us whenever you are ready.", 0],
  ["assessment", "Reminder: online test incomplete", "Hi Alex, our records show your online test for the {role} application has not been completed. Please finish it by tomorrow to remain in consideration.", 1],
  ["assessment", "One-way video interview", "Hello Alex,\n\nYou have been invited to complete a one-way video interview for {role}. You will record answers to five questions. The invitation is valid for 7 days.\n\nGood luck", 1],
  // ---- verification codes ----
  ["verification_code", "Your verification code", "Your verification code for the {co} career site is 402917. It expires in 10 minutes.", 0],
  ["verification_code", "Verify your email to continue", "Hi Alex, please verify your email address to finish setting up your candidate account at {co}. Click the link below.", 0],
  // ---- offers ----
  ["offer", "Offer letter - {role}", "Dear Alex,\n\nWe are pleased to offer you the position of {role} at {co}. Please find your offer letter attached, including your start date and salary. Kindly sign and return it by December 10.\n\nWelcome aboard!", 1],
  ["offer", "Congratulations!", "Hi Alex, congratulations! I'm thrilled to let you know we'd like to offer you the {role} job. I'll send the formal offer paperwork this afternoon.", 0],
  ["offer", "Your offer from {co}", "Hi Alex, it's my pleasure to extend you an offer for the {role} role. Please review the attached offer and let us know your decision within 3 business days.", 1],
  ["offer", "Job offer: {role}", "Dear Alex,\n\nOn behalf of {co}, I'm happy to extend a conditional offer of employment for {role}, contingent upon a successful background check.\n\nSincerely,\nHR", 0],
  ["offer", "Welcome to the team", "Hi Alex, we were very impressed and would love for you to join us as our new {role}. Attached is your offer with the details of compensation and benefits.", 0],
  ["offer", "Verbal offer follow-up", "Hi Alex, following our call today, I'm confirming our offer for the {role} position at the hourly rate we discussed. Please accept the offer in the portal by Monday.", 1],
  // ---- other (look-alikes) ----
  ["other", "Your subscription has been cancelled", "Hi Alex, we're sorry to see you go. Your subscription has been cancelled and you will not be charged again. We hope to see you back soon.", 0],
  ["other", "Thank you for your order", "Thanks for your order, Alex! We have received it and will let you know when it ships. Order number 55120.", 0],
  ["other", "Webinar invitation: hiring trends", "Hi Alex, you're invited to our free webinar on hiring trends in 2027. Register now to save your seat.", 0],
  ["other", "Unfortunately, your card was declined", "Hi Alex, unfortunately the card on file was declined for your recent purchase. Please update your payment method.", 0],
  ["other", "Your rental application", "Dear Alex, thank you for your rental application. Unfortunately we have decided to move forward with another applicant for the apartment.", 0],
  ["other", "We've received your return", "Hi Alex, we've received the item you returned. Your refund will be processed within 5 to 7 business days.", 0],
  ["other", "Job alert: 12 new jobs for you", "Alex, here are 12 new jobs that match your saved search for Store Manager near you. Apply today!", 0],
  ["other", "Your scholarship application", "Dear Alex, thank you for applying for the community scholarship. We regret to inform you that you were not selected this year.", 0],
];

/** The sixth held-out set, as written: { id, label, subject, body, deadline }. */
export function heldOut6Corpus() {
  return H6.map(([label, subject, body, deadline], i) => {
    const co = CO[i % CO.length];
    const role = ROLE[i % ROLE.length];
    const fill = (s) => s.replaceAll("{co}", co).replaceAll("{role}", role);
    return { id: 6001 + i, label, subject: fill(subject), body: fill(body), deadline: Boolean(deadline), company: co, role };
  });
}
