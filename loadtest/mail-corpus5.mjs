// FIFTH HELD-OUT SET (H5) of FICTIONAL recruitment mail, written on 1 Dec
// 2026 after the reader was tuned on H4 (Operation Overdrive, workstream 9,
// certification). Committed before any reader read it: its FIRST reading is
// the generalisation figure of the reader as it stands after H4's fixes
// (docs/completion/fc-mail2.md), per class, with 95% Wilson intervals.
//
// Every employer, role, person, address, code and number is made up; no line
// was copied from anybody's mailbox. Same labels as loadtest/mail-corpus.mjs.
// Each entry is a distinct wording.

const CO = [
  "Arbor Point Veterinary", "Blue Heron Credit", "Cedar Run Manufacturing", "Delmont Public Library", "Elmstead Home Health",
  "Fairhaven Marina", "Glenrock Analytics", "Highmoor Construction", "Inkwell Publishing", "Jasper Valley Farms",
  "Keystone Freight Lines", "Lantern Hill Academy", "Meridian Bay Hospital", "Nettlefield Insurance", "Orchard Row Grocers",
];
const ROLE = [
  "Veterinary Assistant", "Loan Officer", "Production Supervisor", "Library Associate", "Home Health Aide",
  "Dock Attendant", "Data Engineer", "Project Estimator", "Copy Editor", "Farm Hand",
  "Dispatcher", "Teaching Assistant", "Respiratory Therapist", "Underwriting Assistant", "Produce Clerk",
];

const H5 = [
  // ---- rejections ----
  ["rejection", "{role} - application", "Hi Alex,\n\nThank you for your interest in the {role} role at {co}. We've had a lot of strong applicants and, after reviewing your application, we've decided not to move forward with it.\n\nBest of luck,\nRecruiting"],
  ["rejection", "Your application has not been successful", "Dear Alex,\n\nThank you for applying for {role}. I'm sorry to inform you that your application has not been successful on this occasion.\n\nKind regards,\nHR Officer"],
  ["rejection", "Outcome: {role}", "Hello Alex,\nWe have now completed shortlisting for {role}. Unfortunately you have not been shortlisted. Thank you for the time you took to apply.\n{co}"],
  ["rejection", "{co}: an update on your application", "Hi Alex, I'm writing with an update on the {role} role. The hiring team has chosen to proceed with other candidates whose experience is a closer match. We appreciate your interest in {co}."],
  ["rejection", "Re: Interview on Tuesday", "Hi Alex, thank you again for coming in on Tuesday. We've thought carefully and have decided to offer the position to another applicant. I enjoyed meeting you and wish you the best."],
  ["rejection", "Your candidacy", "Dear Alex,\n\nWe regret to inform you that, following review, you have not been selected for the {role} position. We encourage you to apply for future vacancies.\n\nRecruitment Services"],
  ["rejection", "Thank you for applying to {co}", "Hi Alex,\n\nThanks for applying. We've reviewed your application for {role} and won't be progressing it at this stage. We wish you every success.\n\n{co} Careers\n\nYou received this email because you applied for a job. Unsubscribe."],
  ["rejection", "Application declined - {role}", "Your application for {role} has been declined by the hiring team. Thank you for your interest in {co}. You can view other openings on our careers site."],
  ["rejection", "Regarding the {role} role", "Hi Alex, I hope you're well. I wanted to let you know that we've filled the {role} role with an internal candidate, so we won't be taking your application any further. Thanks for your patience."],
  ["rejection", "Your interview with {co}", "Dear Alex,\n\nThank you for your time interviewing for {role}. After careful consideration, we have concluded that another candidate's experience better suits the needs of the team. We appreciate your interest.\n\nRegards"],
  ["rejection", "{role} application status", "Hello Alex,\n\nAfter reviewing your application, the hiring manager has decided not to schedule an interview. We will keep your information on file for six months.\n\nThank you"],
  ["rejection", "From {co} Talent Acquisition", "Alex,\n\nThank you for applying. We are sorry to say that we cannot offer you a position at this time. Please continue to check our careers site for other roles.\n\nTalent Acquisition"],
  ["rejection", "We're moving ahead with other candidates", "Hi Alex, thank you for applying for {role}. We're moving ahead with other candidates for this role. All the best in your search!"],
  ["rejection", "Your application to {co} for {role}", "Dear Alex,\n\nThank you for your application. We have carefully considered it but, on this occasion, we will not be inviting you to interview.\n\nYours sincerely,\nPeople Services"],
  ["rejection", "Re: {role} final interview", "Hi Alex, thanks for meeting the leadership team last week. Unfortunately, we've decided to go with a candidate who has more management experience. It was a tough call and I hope you'll stay in touch."],
  ["rejection", "{co} - candidate update", "Hello Alex,\n\nYour application for {role} will not be moving forward in our hiring process. We appreciate the time and effort you put into applying.\n\nThis message was sent automatically. Please do not reply."],
  ["rejection", "Re: Following up", "Hi Alex, apologies for the delay in getting back to you. The position has been filled, and I'm afraid we won't be moving forward with your application. Thanks again for your interest."],
  ["rejection", "{role} - thank you", "Dear Alex, we were impressed by your background, but after much deliberation we have decided that you are not the right fit for this particular role. We wish you well."],
  ["rejection", "Notification regarding your application", "Dear Applicant,\n\nThank you for your application for {role}. We regret that you were not successful in progressing to the next stage of the selection process.\n\nHuman Resources\n{co}"],
  ["rejection", "Hiring decision for {role}", "Hi Alex,\n\nWe wanted to follow up on your application. The team has made a hiring decision for the {role} role and you were not selected. We sincerely appreciate your interest in {co}.\n\nTake care"],
  ["rejection", "Thanks for your time, Alex", "Hi Alex, thanks for the great conversation earlier this week. After discussing it with the team, we've decided to keep looking for someone with more hands-on experience. Best of luck."],
  ["rejection", "Your {co} application status", "Your application status has changed. Status: Not Selected. Position: {role}. Thank you for considering {co}."],
  ["rejection", "{role}", "Dear Alex,\n\nThank you for attending the assessment centre. I'm sorry to let you know that on this occasion you have not been successful. Detailed feedback is available on request.\n\nBest wishes"],
  ["rejection", "Your application - outcome", "Hello Alex, thank you for your patience. Having reviewed all applications, we are unable to take your application further for {role}. We wish you every success in the future."],
  ["rejection", "Re: Application for {role}", "Hi Alex, thanks for applying. We're looking for someone with at least five years of experience for this role, so we won't be moving forward. Thanks for your interest though!"],
  ["rejection", "An update on {role}", "Dear Alex,\n\nThank you for your application. Unfortunately, we have decided to pursue other applicants at this time. Please do not hesitate to apply for other roles in future.\n\nRecruitment"],
  ["rejection", "Update about your interview", "Hi Alex, I want to thank you for interviewing with us. The team has decided not to move forward to the next round with your candidacy. I appreciate the time you spent with us."],
  ["rejection", "{co} application", "Dear Alex,\nWe acknowledge your application for {role}. Regrettably, we will not be proceeding with your application as other candidates more closely matched the requirements.\nThank you."],
  ["rejection", "Your application to {role}", "Hi Alex,\n\nThank you for submitting your application. We've decided to move forward with other applicants whose skills and experience align more closely with the role. We hope you find the right opportunity soon.\n\n{co}"],
  ["rejection", "Selection outcome", "Dear Alex,\n\nThe selection panel has completed interviews for the post of {role}. I am writing to inform you that you have not been offered the post.\n\nYours sincerely"],

  // ---- position closed ----
  ["position_closed", "{role} - recruitment cancelled", "Dear Alex,\n\nWe are writing to let you know that the recruitment for {role} has been cancelled. The position will not be filled at this time. Thank you for your interest in {co}.\n\nHR"],
  ["position_closed", "Update: {role} opening closed", "Hi Alex, the {role} opening has been closed and we're no longer hiring for it. Thanks for applying - we'll let you know if anything similar opens up."],
  ["position_closed", "{role} position withdrawn", "Hello Alex,\n\nDue to changes in our organizational needs, the {role} position has been withdrawn. All applications have been closed.\n\nRegards,\n{co}"],
  ["position_closed", "Regarding your application for {role}", "Dear Alex, we wanted to inform you that the {role} vacancy has been cancelled following a budget review. We apologise for any inconvenience."],
  ["position_closed", "Job no longer available", "Hi Alex, the job you applied for ({role}) is no longer available as the department decided not to fill it. Please feel free to apply for other positions."],
  ["position_closed", "{co}: role on indefinite hold", "Dear Alex,\n\nThe {role} role has been put on hold indefinitely, and we have closed the search. We appreciate your interest and the time you spent applying.\n\nTalent Team"],
  ["position_closed", "Requisition cancelled", "Your application for {role} (Req 7781) is no longer active because the requisition was cancelled by the hiring manager. No action is needed."],

  // ---- receipts ----
  ["receipt", "Thank you for applying!", "Hi Alex,\n\nThanks for applying for the {role} position at {co}. We've received your application and will review it soon. If there's a match, we'll be in touch about next steps.\n\nRecruiting Team"],
  ["receipt", "Application received - {role}", "Dear Alex,\n\nWe confirm receipt of your application for {role}. Our team will review your application and contact you should you be selected for an interview.\n\nRegards,\nHR"],
  ["receipt", "Your application to {co}", "Thank you for your application for {role}. This email confirms that it was submitted successfully. Please do not reply to this email."],
  ["receipt", "We have your application", "Hi Alex! We have your application for {role}. Our hiring managers review applications every week; if your experience is a fit, they'll reach out to you directly."],
  ["receipt", "Application submitted: {role}", "Hello Alex,\n\nYour application for {role} has been submitted. Application number: 88-2190. You can check the status by logging in to your account.\n\n{co} Careers"],
  ["receipt", "{co} - thanks for your application", "Dear Alex,\n\nThank you for your interest in {co}. Your application for {role} has been received and is being routed to the hiring team.\n\nSincerely,\nTalent Acquisition"],
  ["receipt", "Confirmation: {role}", "Thank you for applying to {co}! This is an automated confirmation that we received your application for {role}. Due to the volume of applications, we can only contact candidates who are selected for interview."],
  ["receipt", "Thanks for applying to {co}", "Hey Alex, thanks for applying! We've got your application for {role} and we're excited to learn more about you. We'll be in touch soon."],
  ["receipt", "Your application", "Dear Alex,\nYour application for the post of {role} has been received. The closing date is 18 December and shortlisting will take place shortly after.\nKind regards,\nRecruitment Team"],
  ["receipt", "Application acknowledgement - {co}", "Hello Alex, we acknowledge receipt of your application and resume for {role}. Our recruitment team will evaluate your qualifications and contact you if you are selected to proceed."],
  ["receipt", "Your application has been submitted", "Congratulations on taking the next step in your career! Your application to {co} for {role} has been submitted. We'll notify you about any updates."],
  ["receipt", "Re: {role} - resume", "Hi Alex, thanks for sending over your resume. I've shared it with the {role} hiring team and will let you know if they'd like to set up a call."],
  ["receipt", "Thank you for your interest in {role}", "Dear Alex,\n\nThank you for applying for {role}. We have received your application and will review it against the requirements of the role. We aim to get back to all applicants within two weeks.\n\n{co} People Team"],
  ["receipt", "Application complete", "Alex, your application for {role} at {co} is complete. Thank you for applying! Our recruiters will review it and reach out if your background matches what we're looking for."],
  ["receipt", "{co} received your application", "We received your application for {role}. Thank you for your interest in joining our team. If you're selected to move forward, a recruiter will contact you."],
  ["receipt", "Thanks, Alex - application received", "Hi Alex,\n\nThis is just to let you know that your application for {role} reached us. You don't need to do anything else right now.\n\nBest,\n{co} Hiring"],
  ["receipt", "Your job application to {co}", "Dear Alex, thank you for submitting your job application for {role}. We appreciate your interest. Your application will be reviewed and you'll hear from us once a decision has been made about interviews."],

  // ---- status updates ----
  ["status_update", "Update on your {role} application", "Hi Alex,\n\nThanks for your patience. We're still reviewing applications for {role} and expect to begin interviews in early January. We'll be in touch then.\n\n{co} Recruiting"],
  ["status_update", "Your application is being reviewed", "Hello Alex, your application for {role} is currently being reviewed by our team. We will contact you once the review is complete."],
  ["status_update", "{role}: a short delay", "Dear Alex, our review of applications for {role} is taking a little longer than planned. We appreciate your patience and hope to be in touch next week."],
  ["status_update", "Status update: {role}", "Your application for {role} has moved to the Hiring Manager Review stage. No action is required at this time."],
  ["status_update", "Still in the running", "Hi Alex, just a quick note to say you're still in the running for the {role} role. The team is finishing interviews this week and we'll update you soon."],
  ["status_update", "{role} hiring on hold", "Hi Alex, the {role} hiring process is temporarily on hold while we review our budget. Your application remains active and we'll be in touch when things restart."],
  ["status_update", "Re: Checking in", "Hi Alex, thanks for checking in. No decision has been made yet on the {role} role. I expect to have news for you by the end of next week."],
  ["status_update", "Interview cancelled", "Hi Alex, I'm sorry to let you know that we have to cancel tomorrow's interview for {role} due to a family emergency on the hiring manager's side. I'll be in touch to rebook."],
  ["status_update", "Your background check", "Hello Alex, your background check for {role} has been initiated and is in progress. We'll be in touch once it is complete."],
  ["status_update", "Application in review", "Dear Alex, the hiring committee for {role} is reviewing applications this week. We expect to contact shortlisted applicants by 15 December."],
  ["status_update", "{co} - update", "Hi Alex, we've completed the first round of interviews for {role} and are now reviewing feedback. We hope to have an update for you within a week."],
  ["status_update", "We haven't forgotten you", "Hi Alex, I know it's been a while since you applied for {role}. The hiring team has been busy, but your application is still active and we'll be in touch soon."],

  // ---- interviews ----
  ["interview", "Interview request - {role}", "Hi Alex,\n\nThanks for applying for {role}. We'd like to invite you for an interview. Could you let me know your availability for next Tuesday or Wednesday?\n\nThanks,\nRecruiter"],
  ["interview", "Book your interview with {co}", "Hello Alex,\n\nYou've been shortlisted for {role}! Please use the link below to book your interview slot. Interviews are 45 minutes on Microsoft Teams.\n\nBest regards"],
  ["interview", "Phone call about {role}", "Hi Alex, I'm the recruiter for {role}. Are you available for a 20-minute phone call this Thursday or Friday? Let me know what time suits you."],
  ["interview", "Your interview is confirmed", "Hi Alex, your interview for {role} is confirmed for Wednesday, December 9 at 3:30 PM. You'll meet with the department head. See you then!"],
  ["interview", "Second round - {role}", "Dear Alex,\n\nWe enjoyed speaking with you and would like to invite you to a second-round interview at our office. Please share your availability for the week of December 14.\n\nKind regards"],
  ["interview", "Next step for {role}", "Hi Alex, congratulations - you've been selected to move forward to a video interview with the hiring manager. Please pick a time on the calendar link below."],
  ["interview", "Interview invitation", "Dear Alex, thank you for your application for {role}. We are pleased to invite you to interview on Monday 14 December at 11:00. Please confirm whether this time is convenient."],
  ["interview", "Re: {role} - time to chat?", "Hi Alex, thanks for your application! I'd love to set up a quick call to learn more about you. Does Tuesday at 2pm work?"],
  ["interview", "Change of interview time", "Hi Alex, we need to move your interview for {role} to Thursday at 4:00 PM instead of 2:00 PM. Please let me know if that works."],
  ["interview", "Onsite interview details", "Hi Alex,\n\nYou're scheduled for an onsite interview on Friday at 10 AM at our plant. Please check in at the front office and bring a photo ID.\n\nThanks"],
  ["interview", "Let's meet - {role}", "Hi Alex, the hiring manager would like to meet you for a coffee chat about the {role} role next week. Which day works best for you?"],
  ["interview", "Panel interview - {co}", "Dear Alex,\n\nYou are invited to a panel interview for the post of {role}. The interview will take place on 16 December at 14:00 at our head office. Please reply to confirm your attendance.\n\nRegards"],
  ["interview", "Zoom link for your interview", "Hi Alex, here's the Zoom link for your interview tomorrow at 9:30 AM for {role}. Looking forward to talking with you!"],
  ["interview", "Schedule a call with {co}", "Hello Alex, thanks for applying to {role}. Please schedule a 30-minute introductory call with our recruiting team using this link."],
  ["interview", "Re: Interview times", "Hi Alex, great - I've booked you in for Monday at 1pm with the team lead. A calendar invite is on its way."],
  ["interview", "Interview with the director", "Hi Alex, the director would like to speak with you as the final step for {role}. Would Wednesday or Thursday afternoon work for a 30-minute call?"],

  // ---- recruiter inquiries ----
  ["recruiter_inquiry", "A {role} role you might like", "Hi Alex, I'm a recruiter at a staffing agency. I came across your resume and have a {role} opening with a client that pays well. Would you be interested in hearing more?"],
  ["recruiter_inquiry", "Opportunity at {co}", "Hi Alex, I'm on the recruiting team at {co}. Your experience stood out and I think you'd be a great fit for a {role} position we're hiring for. Open to a quick chat?"],
  ["recruiter_inquiry", "Are you looking?", "Hi Alex, are you currently open to new roles? I'm working with several employers who need a {role}. Let me know and I'll send details."],
  ["recruiter_inquiry", "Contract role", "Hello Alex, I have a 3-month contract {role} role available immediately, remote. Is this something you'd be interested in?"],
  ["recruiter_inquiry", "Your profile", "Hi Alex, I saw your profile online and wanted to reach out about a permanent {role} position with one of our clients. Would you like to discuss?"],
  ["recruiter_inquiry", "Hiring a {role}", "Hi Alex, I'm hiring a {role} for my team at {co} and a colleague recommended you. Would you be up for a conversation?"],
  ["recruiter_inquiry", "Talent search - {role}", "Dear Alex, our search firm has been retained to find a {role} for a regional employer. Your background appears to be a strong match. Please let us know if you would be open to a confidential discussion."],

  // ---- assessments ----
  ["assessment", "Assessment for {role}", "Hi Alex,\n\nThanks for applying! The next step is a short online assessment. Please complete it within 3 days using the link below.\n\n{co} Recruiting"],
  ["assessment", "Your skills assessment", "Hello Alex, please complete the skills assessment for {role} by Friday at 5 PM. It takes about 25 minutes and can be done on a computer or phone."],
  ["assessment", "Complete your questionnaire", "Dear Alex, as part of your application for {role}, please complete the attached pre-screening questionnaire and return it within five working days."],
  ["assessment", "Take-home exercise", "Hi Alex, thanks for the great first call! The next stage is a take-home exercise. Please return it within a week; you should not need more than three hours."],
  ["assessment", "Invitation: personality assessment", "Hi Alex,\n\n{co} has invited you to complete a personality assessment for the {role} role. There are no right or wrong answers. The link expires in 7 days.\n\nThanks"],
  ["assessment", "Reminder: your assessment", "Hi Alex, a friendly reminder that your online assessment for {role} is still incomplete. Please complete it by Sunday to stay in consideration."],
  ["assessment", "Codility test invitation", "Hi Alex, you have been invited to take a Codility test for the {role} position at {co}. You will have 60 minutes once you begin. Good luck!"],
  ["assessment", "Recorded video questions", "Dear Alex,\n\nAs part of the next stage for {role}, please record answers to four short questions using our one-way video platform. Please complete it by Wednesday.\n\nRegards"],

  // ---- verification codes ----
  ["verification_code", "Your security code", "Your security code for the {co} careers site is 671204. It will expire in 10 minutes."],
  ["verification_code", "Confirm your email", "Hi Alex, please confirm your email address to finish creating your candidate account at {co}. Click the button below to confirm."],
  ["verification_code", "Your sign-in code", "Here is your sign-in code for the applicant portal: 559012. If you did not try to sign in, ignore this message."],
  ["verification_code", "Activate your account", "Welcome to the {co} careers portal! Activate your account using the link below to start applying for jobs."],
  ["verification_code", "One-time verification code", "Your one-time verification code to continue your job application is 830441. This code expires in 15 minutes."],
  ["verification_code", "Verify your email to complete your application", "Hello Alex, please verify your email address to complete your application for {role}. Enter code 228109 on the careers page."],

  // ---- offers ----
  ["offer", "Offer letter - {role}", "Dear Alex,\n\nWe are delighted to offer you the position of {role} at {co}. Your offer letter is attached; please sign and return it by December 11.\n\nWarm regards,\nHR"],
  ["offer", "Great news!", "Hi Alex, I'm so pleased to tell you that we'd like to offer you the {role} job! I'll send over the official offer shortly. Congratulations!"],
  ["offer", "Your employment offer", "Dear Alex,\n\nFollowing your interview, we are pleased to offer you employment as {role}, starting January 6, 2027, at $24 per hour. Please indicate your acceptance by signing the enclosed letter.\n\nSincerely"],
  ["offer", "Offer of appointment", "Dear Alex, I am pleased to offer you the post of {role}, subject to satisfactory references. Please confirm in writing whether you accept this offer."],
  ["offer", "Offer details - {co}", "Hi Alex, congratulations! As discussed on the phone, we're extending you an offer for {role}. Details on salary, benefits and start date are in the attached document. Please review and let us know by Friday."],
  ["offer", "Contingent job offer", "Dear Alex,\n\nWe are pleased to extend a contingent offer of employment for the {role} position. This offer is contingent on a successful background check.\n\nRegards,\n{co} HR"],

  // ---- other ----
  ["other", "Top jobs for you this week", "We found 9 new {role} jobs that match your preferences. Apply today!"],
  ["other", "Your mortgage application", "We're sorry, but we are unable to approve your mortgage application at this time. A letter explaining the decision will follow by post."],
  ["other", "Your parking permit application", "Your application for a residential parking permit has been received and will be processed within 10 business days."],
  ["other", "Thanks for your donation", "Thank you for your generous donation to the animal shelter. Your support makes a difference!"],
  ["other", "Webinar recording", "Thanks for registering for our webinar on remote work. The recording and slides are now available."],
  ["other", "Your subscription renews soon", "Your annual subscription will renew on December 20. No action is needed if you'd like to continue."],
  ["other", "Re: Saturday", "Hey! Are you free Saturday afternoon to help me move? I can pay you in pizza."],
  ["other", "Job fair next week", "Don't miss the Regional Job Fair next Wednesday. Over 50 employers will be hiring on the spot."],
  ["other", "Your apartment application", "Thank you for applying to Maple Court Apartments. Unfortunately, your application was not approved."],
  ["other", "Career tips newsletter", "In this issue: how to write a cover letter that stands out, and five questions to ask at the end of an interview."],
  ["other", "Your account login", "A new sign-in to your email account was detected from a new device. If this was you, no action is needed."],
  ["other", "Order confirmation", "Thank you for your order! Your items will be shipped within 2 business days."],
];

/** The fifth held-out set (H5), each wording under one employer and one role, cycled. */
export function heldOut5Corpus() {
  return H5.map(([label, subject, body], i) => {
    const co = CO[(i * 4 + 2) % CO.length];
    const role = ROLE[(i * 7 + 3) % ROLE.length];
    const fill = (s) => s.replaceAll("{co}", co).replaceAll("{role}", role);
    return { id: 5001 + i, label, subject: fill(subject), body: fill(body), company: co, role };
  });
}

// FIFTH REVIEW SET (14): look-alikes written after H4's and H5's fixes to
// attack the phrases they added (closed applications, "cannot offer you a
// position", conditional asks, moved interviews, a recruiter's first word).
// Tuned on, so not held out; its first reading is in fc-mail2.md.
const REVIEW5 = [
  ["status_update", "Your application", "Hi Alex, as you asked, we have closed your application for the Copy Editor role. You are welcome to apply again at any time."],
  ["status_update", "Interviews", "Hi Alex, we will not be scheduling interviews until the new year because of the holidays. Your application remains active."],
  ["receipt", "Application received", "Thank you for applying for the Dispatcher position. We will review your application, and if the hiring manager would like to set up a call, a recruiter will contact you."],
  ["interview", "Interview moved", "Hi Alex, your interview with the team lead has been moved to Friday at 2:00 PM. The location is unchanged."],
  ["other", "Kitchen remodel", "Hi Alex, I'm hiring a contractor for my kitchen remodel. Would you be interested in giving me a quote?"],
  ["other", "Your apartment search", "We cannot offer you a lease at this time. Please check back next month for available units."],
  ["status_update", "Re: Data Engineer", "Hi Alex, we're not able to offer you a decision yet - the hiring manager is still interviewing. I'll update you next week."],
  ["interview", "Re: Copy Editor", "Hi Alex, thanks for applying! I'd love to set up a call this week. Are you free Wednesday at 10?"],
  ["receipt", "Thanks for applying", "Thanks for applying to the Library Associate role. If we'd like to move forward, we'll reach out to schedule an interview. No reply needed."],
  ["other", "Neighborhood update", "The community garden application window has closed. Plots will be assigned next week."],
  ["other", "Your loan", "Unfortunately we are unable to offer you a loan at this time based on the information provided."],
  ["status_update", "Your references", "Hi Alex, we have now received both of your references for the Loan Officer position and will be in touch with a decision soon."],
  ["recruiter_inquiry", "Data Engineer roles", "Hi Alex, I'm hiring a Data Engineer for a client in fintech. Your experience looks like a great fit - would you like to hear more about the position?"],
  ["interview", "Change of plan", "Hi Alex, could we move your interview to tomorrow at 11 instead? The hiring manager has a conflict this afternoon."],
];

/** The fifth review set, as written. */
export function review5Corpus() {
  return REVIEW5.map(([label, subject, body], i) => ({ id: 5501 + i, label, subject, body, company: "", role: "" }));
}
