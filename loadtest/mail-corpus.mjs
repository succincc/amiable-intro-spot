// A labelled corpus of FICTIONAL recruitment mail, for measuring the mail
// reader (classify.server.ts) class by class: mailaudit.mjs corpus, the
// vitest suite mail-corpus.test.ts and unit.mjs all read it.
//
// Every employer, role, person, address and number here is made up. No line
// was copied from anybody's mailbox. Each entry is [label, subject, body];
// {co} and {role} are filled from the fictional lists below so that one
// wording is read under several employers' names.
//
// Labels (what a careful person would file it as):
//   rejection          a definitive no for this application (after an
//                      interview too)
//   position_closed    the job itself was cancelled, closed or withdrawn
//   receipt            the application was received (conditional language
//                      such as "if your qualifications match, we will
//                      contact you" included: that is a receipt)
//   status_update      still reviewing, on hold, timeline news: no decision
//   interview          asks for a time, invites to interview, or confirms one
//   recruiter_inquiry  a recruiter writing first about a role
//   assessment         a test, questionnaire or one-way video to complete
//   verification_code  a code or a link to verify an address or account
//   offer              an offer of employment
//   other              unrelated: newsletters, job alerts, talent-community
//                      mail, personal and commercial mail

const CO = [
  "Acme Robotics", "Bluefin Analytics", "Cobalt Health Partners", "Driftwood Logistics", "Evergreen Credit Union",
  "Foxglove Media Lab", "Granite Mutual Insurance", "Harborline Shipping", "Ironbark Software", "Juniper Ridge Bank",
  "Kestrel Aerospace", "Lumen Pharmacy Group", "Maplewood School District", "Northwind Utilities", "Orchid Hotels",
];
const ROLE = [
  "Senior Data Analyst", "Customer Success Manager", "Registered Nurse - Med Surg", "Logistics Coordinator", "Member Service Representative",
  "Video Producer", "Claims Adjuster II", "Warehouse Supervisor", "Backend Engineer", "Branch Operations Manager",
  "Quality Engineer", "Pharmacy Technician", "Middle School Math Teacher", "Field Service Technician", "Front Desk Agent",
];

const R = [
  // ---- definitive rejections, many wordings ---------------------------------
  ["rejection", "Your application to {co}", "Hi Sam,\nThank you for your interest in the {role} position. After careful consideration, we have decided to move forward with other candidates whose experience more closely matches our needs.\nBest,\nThe {co} Talent Team"],
  ["rejection", "Update on your application", "Thank you for applying to {co}. Unfortunately, the position has been filled. We wish you the best in your search."],
  ["rejection", "{role} at {co}", "Dear Sam, we appreciate the time you invested in applying. You were not selected for this role. We encourage you to apply for future openings."],
  ["rejection", "Application status", "Thank you for your interest in {co}. We will not be moving forward with your application at this time."],
  ["rejection", "Regarding your application", "After careful consideration, we regret that we are unable to offer you a position at this time. We will keep your resume on file for future opportunities."],
  ["rejection", "Thank you for your interest in {co}", "Hi Sam, thank you for applying for the {role} role. We received many strong applications and have decided to pursue other applicants for this position. We wish you success."],
  ["rejection", "Your candidacy", "We have reviewed your background and determined that we will not be proceeding with your candidacy for the {role} opening."],
  ["rejection", "{co} - {role}", "Thank you for your application. Although your qualifications are impressive, we have chosen to move ahead with another candidate."],
  ["rejection", "An update from {co}", "We wanted to let you know that we have decided not to progress your application further. Thank you for considering a career with us."],
  ["rejection", "Application update", "Dear applicant, we have filled the {role} position with a candidate whose skills better align with the role. Thank you for your interest."],
  ["rejection", "Re: {role}", "Hi Sam,\nThanks again for taking the time to interview with our team last week. It was a difficult decision, but we have decided to go with another candidate. We truly enjoyed meeting you.\nRegards,\nPriya"],
  ["rejection", "Following up on your interview", "Thank you for meeting with us about the {role} role. After much deliberation the team has selected a different candidate. We appreciate your time and interest."],
  ["rejection", "Your application for {role}", "Unfortunately your application was unsuccessful on this occasion. Thank you for applying."],
  ["rejection", "{co} Careers", "We regret to inform you that you have not been selected to move forward in our hiring process for {role}."],
  ["rejection", "Thank you", "We appreciate your interest in joining {co}. At this time, we have decided to move in a different direction for this role."],
  ["rejection", "Your recent application", "Thank you for applying. While your background is impressive, it is not the right fit for this particular position. We encourage you to apply for other roles that match your skills."],
  ["rejection", "Status of your application", "Your application for the {role} position is no longer under consideration. Thank you for your interest in {co}."],
  ["rejection", "Update regarding {role}", "We are writing to let you know that we will not be able to offer you an interview for this position. We received a high volume of qualified applicants."],
  ["rejection", "Your application", "Dear Sam,\n\nThank you for your interest in {co}. After reviewing your application, we have decided not to move forward. We wish you the best of luck in your job search.\n\nSincerely,\nRecruiting"],
  ["rejection", "{role} - application outcome", "Hi Sam, I'm sorry to share that we won't be moving forward with your application. We had many great candidates and had to make some tough decisions."],
  ["rejection", "Thanks for applying to {co}", "We have carefully reviewed your application and, unfortunately, we will not be inviting you to interview for this role."],
  ["rejection", "Your {co} application", "Thank you for your patience. The hiring team has completed its review and the role has been offered to another candidate."],
  ["rejection", "Application decision", "Thank you for applying. We have decided to proceed with candidates who more closely meet the requirements of the position."],
  ["rejection", "About the {role} role", "Hi Sam, after our conversation the hiring manager decided to keep looking for someone with more direct experience in fleet maintenance. I wish I had better news. Thanks again for your time."],
  ["rejection", "Your interview with {co}", "Thank you for interviewing for the {role} position. While we were impressed with your background, we have decided to extend an offer to another candidate."],
  ["rejection", "{co}: application status", "Your application has been declined for the {role} requisition. You may continue to apply for other positions on our career site."],
  ["rejection", "Thank you for your interest", "We have reviewed your qualifications and, at this point, we are not able to move you forward in the process. We appreciate your interest in {co}."],
  ["rejection", "Your application was reviewed", "Dear Sam, thank you for applying. Following a review of your application, we will not be taking it further. Best wishes for the future."],
  ["rejection", "{role}", "Thank you for your time. The team has elected to pursue other candidates for this opening. We will retain your information in our talent pool."],
  ["rejection", "Update from the {co} hiring team", "We wanted to follow up on your application. We have identified candidates whose experience more closely aligns with our current needs and will be continuing with them."],
  ["rejection", "Your application with {co}", "Thank you for your interest. We have reviewed your application and decided that other applicants are better suited for the role."],
  ["rejection", "{role} candidacy", "Hello Sam, this is a quick note to let you know we're not able to move forward with your candidacy. Thank you for the time you spent with the team."],
  ["rejection", "Application for {role}", "We regret to advise that your application for the above position has not been successful."],
  ["rejection", "Your application status has changed", "Your application status for {role} has been updated to: Not Selected. Thank you for your interest in {co}."],
  ["rejection", "Re: Next steps", "Hi Sam, thank you for completing the final round. Unfortunately, we've decided not to extend an offer. I appreciate your patience throughout the process."],
  ["rejection", "{co} application", "Thank you for applying. The position you applied for has been filled by an internal candidate."],
  ["rejection", "Thank you for applying", "Many qualified candidates applied, and after careful review we have selected those whose qualifications best meet our needs. Unfortunately you were not among them."],
  ["rejection", "Your application", "Hi Sam,\nWe appreciate you taking the time to apply. We've reviewed your profile and are going to pass at this time.\nBest,\n{co}"],
  ["rejection", "Your application to {co}", "Thank you for your interest. We are moving forward with other applicants at this time, but we hope you will consider us again."],
  ["rejection", "Decision on your application", "Thank you for applying. We have decided not to offer you the {role} position. We will keep your application on file for six months."],
  ["rejection", "{role} update", "We're reaching out to let you know that we have chosen not to move forward with your application for the {role} position. We wish you all the best."],
  ["rejection", "Your recent interview", "Sam, thank you for coming in to meet the team. We have decided that you are not the best match for this role at this time."],
  ["rejection", "Your {role} application", "Unfortunately we won't be progressing your application to the next stage. Thank you for your interest in {co}."],
  ["rejection", "Application to {co}", "Your skills and background are impressive; however, we have decided to consider other candidates for this position."],
  ["rejection", "{co} Recruiting", "Thank you for applying. Upon review, your application does not meet the minimum qualifications for this position, so it will not be considered further."],
  ["rejection", "Your application", "Thank you for your interest in the {role} position. We have now completed the selection process and regret that your application was not shortlisted."],
  ["rejection", "Thanks from {co}", "We received an overwhelming response to the {role} posting. After careful review, we have decided not to proceed with your application."],

  // ---- job cancellations ---------------------------------------------------
  ["position_closed", "Update on the {role} position", "Thank you for applying. We wanted to let you know that the {role} position has been cancelled and we will not be filling it at this time."],
  ["position_closed", "{co}: requisition closed", "The requisition you applied to has been closed by the hiring team, and no hire will be made. Thank you for your interest."],
  ["position_closed", "Your application to {co}", "We regret to inform you that the position you applied for is no longer available. Due to a change in business needs, the role has been withdrawn."],
  ["position_closed", "Position update", "Hi Sam, the {role} opening has been eliminated as part of a reorganization, so we are closing all applications for it."],
  ["position_closed", "{role}", "Thank you for your interest. The hiring manager has decided not to fill this position, and the posting has been cancelled."],
  ["position_closed", "Job posting closed", "The job you applied for has been closed and is no longer accepting candidates. We are not hiring for this role at this time."],
  ["position_closed", "Update from {co}", "Due to budget changes, we are no longer hiring for the {role} position. We appreciate the time you took to apply."],
  ["position_closed", "{co} - position cancelled", "Please be advised that the {role} vacancy has been cancelled. Your application will not be processed further."],
  ["position_closed", "About your application", "We wanted to let you know the {role} role was put on hold indefinitely and the requisition has been closed. Thank you for your patience."],
  ["position_closed", "Application for {role}", "This position has been withdrawn by the employer and will not be filled. Thank you for applying."],
  ["position_closed", "Regarding the {role} opening", "We have decided to close this opening without making a hire. Thank you for your interest in {co}."],
  ["position_closed", "{co} job update", "The job posting you applied for has been removed, as the position will no longer be filled."],

  // ---- receipts, plain and conditional ---------------------------------------
  ["receipt", "Thank you for applying to {co}", "Hi Sam, we have received your application for the {role} position. Our team will review it and if your qualifications match our needs, we will contact you to schedule an interview."],
  ["receipt", "Application received", "Thank you for your application. If your skills and experience are a good fit, a recruiter will be in touch. Due to the volume of applications, only candidates selected for an interview will be contacted."],
  ["receipt", "We've got your application!", "Thanks for applying to {co}. If you are not selected for this position, we will keep your resume on file for future openings."],
  ["receipt", "{co} - Application Confirmation", "Your application for {role} has been submitted successfully. If we decide not to move forward with your application, we will let you know by email."],
  ["receipt", "Thank you for your interest", "Thank you for your interest in the {role} role at {co}. We are reviewing applications and should you be selected for an interview, we will reach out."],
  ["receipt", "Your application has been received", "This message confirms that we received your application. Please note that we are unable to respond to every applicant individually. If you have not heard from us within 30 days, please assume we have decided to pursue other candidates."],
  ["receipt", "Application submitted: {role}", "You have successfully applied for {role}. You can view the status of your application at any time by signing in to your candidate account."],
  ["receipt", "Thanks for applying!", "We're excited you're interested in {co}. Our recruiting team reviews every application. If there is a match, we'll be in touch about next steps."],
  ["receipt", "Confirmation of your application", "Dear Sam, thank you for submitting your application for the {role} position. We will review your qualifications and contact you if you are selected to move forward."],
  ["receipt", "{co} has received your application", "Hello, thanks for your interest! We've received your application and our team is reviewing it. Should your background match what we are looking for, we will reach out to discuss next steps."],
  ["receipt", "Thank you for applying", "Thank you for applying for {role}. While we are unable to reply to every applicant, candidates not selected will not be contacted, and their applications will be kept on file."],
  ["receipt", "We received your application", "Your application was received. If we determine that your qualifications meet our needs, a member of the team will contact you to arrange an interview."],
  ["receipt", "Application Received - {role}", "Thank you for applying to {co}. We review all applications carefully. If you are a fit, you may be contacted for a phone screen."],
  ["receipt", "Thanks for your application", "Hi Sam, thanks for your interest in joining us. We've received your application for {role} and will be reviewing it shortly."],
  ["receipt", "Your {co} application", "Thank you for applying! This email confirms receipt of your application. We will keep you updated on your status, whether or not you are selected."],
  ["receipt", "Application confirmation", "We have received your resume for the {role} opening. Only shortlisted candidates will be contacted for an interview."],
  ["receipt", "Thank you from {co}", "Thank you for submitting your application. Please allow two to three weeks for us to review it. If you are not selected, you will receive a notification once the position is filled."],
  ["receipt", "Application complete", "Your application is complete. A recruiter will review your profile, and if your experience aligns with the role, we will contact you to schedule a conversation."],
  ["receipt", "{role} - we got it", "Thanks for applying! We got your application and we'll take a look. If it's a match, expect to hear from us about scheduling an interview."],
  ["receipt", "Thank you for your application to {co}", "We appreciate your interest. In the event that your qualifications match the requirements, we will contact you. If we do not move forward, we will keep your details on file."],
  ["receipt", "Your job application", "Hello Sam,\nThank you for applying for the {role} at {co}. We have received your application and it is currently under review.\nKind regards"],
  ["receipt", "Application received for {role}", "Your application has been received and will be reviewed by the hiring team. If your background is a match, a recruiter will reach out to set up a call."],

  // ---- intermediate updates --------------------------------------------------
  ["status_update", "Update on your application", "Hi Sam, we wanted to let you know that we are still reviewing applications for the {role} role. We expect to make decisions within the next two weeks. Thank you for your patience."],
  ["status_update", "Your application is still under review", "Thank you for your patience. Your application remains under consideration and the hiring team is still reviewing candidates."],
  ["status_update", "{role}: hiring timeline", "The hiring process for this role is taking longer than expected. We will be in touch regarding next steps as soon as we can."],
  ["status_update", "Application status update", "Your application for {role} has moved to the review stage. The hiring manager is now reviewing your profile."],
  ["status_update", "Quick update", "Hi Sam, just a quick note that the {role} position is temporarily on hold while we finalize the budget. We will update you when the search resumes."],
  ["status_update", "Your candidacy with {co}", "We are still evaluating candidates for the {role} opening and will let you know the outcome as soon as a decision has been made."],
  ["status_update", "Thanks for your patience", "We're writing to let you know your application is still active and under review for {role}. No action is needed from you at this time."],
  ["status_update", "Status of your application", "The hiring team is currently reviewing applications. We will update you on next steps by the end of the month."],
  ["status_update", "Update: {role}", "We have received a high volume of applications and are working through them. Your application is still being considered."],
  ["status_update", "Your application status", "Your application status for {role} has changed to: In Review."],

  // ---- interviews ------------------------------------------------------------
  ["interview", "Interview invitation - {role}", "Hi Sam, thank you for applying. We would like to invite you to a 30-minute phone interview. Please share your availability for this week."],
  ["interview", "Next steps with {co}", "Hi Sam, the hiring manager reviewed your application and would like to schedule a video interview. Are you available Thursday at 2pm or Friday at 10am?"],
  ["interview", "Schedule your interview", "Please select a time for your interview with {co} using the link below. We look forward to speaking with you."],
  ["interview", "{role} - phone screen", "Hello Sam, I'm the recruiter for the {role} role. I'd like to set up a phone screen. What times work for you next week?"],
  ["interview", "Interview confirmation", "Your interview for the {role} position is confirmed for Tuesday, December 8 at 11:00 AM ET with Dana Ortiz. A video link will follow."],
  ["interview", "Invitation to interview", "Congratulations! You have been selected for an interview for the {role} position. Please reply with three times that suit you."],
  ["interview", "Re: your application", "Hi Sam, thanks for applying. Your background looks like a great fit and we'd love to chat. Could you book a time on my calendar this week?"],
  ["interview", "{co} - second round", "Hi Sam, great news: the team would like to move you forward to the final round. Please let us know your availability for an onsite interview."],
  ["interview", "Interview request", "We were impressed with your application and would like to invite you to interview with our team. When would you be available for a 45-minute video call?"],
  ["interview", "Let's talk about {role}", "Hi Sam, I'm on the hiring team at {co}. I'd like to schedule a brief call to discuss your application. Does Monday afternoon work?"],
  ["interview", "Your interview has been scheduled", "Your interview with {co} has been scheduled for Wednesday at 3:30 PM. Please arrive ten minutes early and ask for Jordan at the front desk."],
  ["interview", "Next step: hiring manager interview", "Thank you for speaking with me. The next step is a 30-minute interview with the hiring manager. Please pick a time that suits you from the options below."],

  // ---- recruiter inquiries ---------------------------------------------------
  ["recruiter_inquiry", "Opportunity at {co}", "Hi Sam, I came across your profile and think you could be a strong fit for a {role} opening on my team. Would you be open to a quick conversation?"],
  ["recruiter_inquiry", "Are you open to new roles?", "Hello Sam, I'm a recruiter with {co}. We have a {role} position that matches your background. Are you open to new opportunities right now?"],
  ["recruiter_inquiry", "{role} role - interested?", "Hi Sam, I noticed your experience in operations. I'm hiring for a {role} and wondered if you'd be interested in learning more."],
  ["recruiter_inquiry", "Quick question", "Hi Sam, I'm reaching out on behalf of {co}, who are growing their team. Your resume caught my eye. Would you be interested in hearing about the role?"],
  ["recruiter_inquiry", "Your profile", "Hello, I'm a talent partner at {co}. I'd love to tell you about an opening that seems aligned with your skills. Let me know if you are interested."],
  ["recruiter_inquiry", "Role you might like", "Hi Sam, I have a client hiring a {role}, fully remote, and your background stood out. Are you currently looking?"],
  ["recruiter_inquiry", "Reaching out from {co}", "Hi Sam! I lead recruiting for our operations group. I saw your profile and think you'd be a great fit for a role we just opened. Open to connecting?"],
  ["recruiter_inquiry", "{co} is hiring", "Hi Sam, I came across your resume on a job board. We're looking for a {role} and I'd love to know whether you're interested."],

  // ---- assessments -----------------------------------------------------------
  ["assessment", "Next step: online assessment", "Thank you for applying to {co}. The next step in our process is an online assessment. Please complete it within 5 days using the link below."],
  ["assessment", "{co} skills assessment", "Hi Sam, as part of your application for {role}, please complete our online skills assessment. It takes about 30 minutes."],
  ["assessment", "Your HackerRank challenge", "You have been invited to take a coding challenge on HackerRank for the {role} position. The test expires in 72 hours."],
  ["assessment", "Action required: complete your assessment", "To continue with your application, please complete the following assessment by Friday at 5 PM."],
  ["assessment", "Video interview invitation", "{co} has invited you to complete a one-way video interview. Record your answers to five questions at a time that suits you."],
  ["assessment", "Pre-employment questionnaire", "Please take a few minutes to complete the pre-employment questionnaire for the {role} role. You have 7 days to finish."],
  ["assessment", "Codility test for {role}", "We would like you to complete a technical test on Codility. The test takes 90 minutes and must be completed within the next 3 days."],
  ["assessment", "Complete your personality assessment", "Thanks for applying. The next stage is a short personality assessment from our partner. Click below to begin."],
  ["assessment", "{co}: take-home exercise", "Hi Sam, as the next step we'd like you to complete a short take-home exercise. Please return it within one week."],
  ["assessment", "HireVue interview - {role}", "You are invited to complete a HireVue digital interview for the {role} role. Please complete it within 5 days."],
  ["assessment", "Assessment invitation", "You have been invited to complete an assessment as part of your application to {co}. Please complete the assessment before it expires."],
  ["assessment", "Please complete the cognitive test", "Your application is moving forward! Please complete the Criteria cognitive aptitude test within 48 hours."],

  // ---- verification codes ----------------------------------------------------
  ["verification_code", "Your verification code", "Your {co} careers verification code is 482913. It expires in 10 minutes."],
  ["verification_code", "Verify your email address", "Please verify your email address to activate your candidate account at {co}. Click the link below."],
  ["verification_code", "Your one-time passcode", "Use the one-time passcode 771204 to sign in to your candidate profile."],
  ["verification_code", "Confirm your account", "Thanks for creating an account on the {co} career site. Please confirm your email to continue your application."],
  ["verification_code", "Security code for your application", "Your security code is 650318. Enter it on the application page to continue applying for {role}."],
  ["verification_code", "Email verification", "Email verification required: enter code 900211 to finish creating your job seeker account."],
  ["verification_code", "Activate your candidate account", "Welcome! Activate your account to track your applications. This link is valid for 24 hours."],
  ["verification_code", "{co} career site: your code", "Here is the code you requested to sign in to the career site: 318844."],

  // ---- offers ----------------------------------------------------------------
  ["offer", "Offer of employment - {role}", "Dear Sam, we are pleased to offer you the position of {role} at {co}. Please find your offer letter attached."],
  ["offer", "Congratulations from {co}!", "Hi Sam, I'm thrilled to extend you an offer to join our team as {role}. The formal offer will follow by email."],
  ["offer", "Your offer letter", "Please review and sign your offer letter by Friday. We are excited to welcome you aboard the team!"],
  ["offer", "Contingent offer", "We are pleased to extend a contingent offer of employment for the {role} position, subject to a background check."],
  ["offer", "Job offer: {role}", "Congratulations! We would like to offer you the {role} role with a start date of January 4. Details are in the attached letter."],
  ["offer", "Welcome to {co}", "Sam, we are delighted to offer you employment as {role}. Please confirm your acceptance by replying to this email."],
  ["offer", "Offer details", "Following your interviews, we are excited to extend an offer for the {role} position. Let's find a time to go over the details."],
  ["offer", "Your {co} offer", "We'd like to formally offer you the {role} position. Your offer letter is ready to sign in the candidate portal."],

  // ---- unrelated: newsletters, job alerts, commercial, personal --------------
  ["other", "New jobs for you", "Based on your search for {role}, here are 12 new jobs you might like. Apply now with one click."],
  ["other", "Your weekly job alert", "15 new {role} jobs near you. See which companies are hiring this week."],
  ["other", "Welcome to the {co} talent community", "Thanks for joining our talent community! We'll send you news about our company and jobs that match your interests."],
  ["other", "{co} newsletter: December", "This month: our new office, a recap of the holiday drive and three tips for your career. Unsubscribe at any time."],
  ["other", "Black Friday deals end tonight", "Save 40% sitewide. Offer expires in 6 hours. Shop now."],
  ["other", "Your order has shipped", "Good news! Your order #48211 has shipped and will arrive Thursday."],
  ["other", "Dinner Saturday?", "Hey Sam, are you free Saturday for dinner? Let me know what time works."],
  ["other", "Your statement is ready", "Your monthly statement is now available. Log in to view it."],
  ["other", "Jobs you may be interested in", "Companies like {co} are hiring for {role}. These roles were picked for you based on your profile."],
  ["other", "Webinar: acing your interview", "Join our free webinar next Tuesday to learn how to schedule your job search and ace every interview. Register now."],
  ["other", "Your subscription renews soon", "Your subscription will renew in 3 days. No action is required."],
  ["other", "Reminder: dentist appointment", "This is a reminder of your appointment on Monday at 9:00 AM. Reply C to confirm."],
  ["other", "{co} is hiring - see open roles", "We're growing! Explore 40 open positions across engineering, sales and operations. Apply today."],
  ["other", "Similar jobs to ones you viewed", "We found new roles similar to {role}. Don't miss out: these positions close soon."],
  ["other", "Thank you for your donation", "Thank you for your generous gift. Your receipt is attached for your records."],
  ["other", "Career fair this Thursday", "Meet recruiters from 30 employers at our virtual career fair. Register to reserve your spot."],
  ["other", "Your password was changed", "The password for your streaming account was changed. If this wasn't you, contact support."],
  ["other", "Photos from the weekend", "Here are the pictures from the hike! We should plan another one soon."],

  // ---- tricky negatives and edge cases ---------------------------------------
  // A rejection that also mentions interviews, next steps, offers or assessments.
  ["rejection", "Interview update", "Thank you for your interest. After careful review we have decided not to move your application forward to the interview stage."],
  ["rejection", "Your assessment results", "Thank you for completing the assessment for {role}. Unfortunately, we will not be moving forward with your application."],
  ["rejection", "Next steps", "Hi Sam, thank you for interviewing with us. We have decided to move forward with other candidates for the next round. We wish you the best."],
  ["rejection", "Re: Offer", "Hi Sam, thanks for your patience. We ended up offering the role to another candidate. It was a close call and we enjoyed getting to know you."],
  ["rejection", "{role} - final decision", "We appreciate the time you spent interviewing with us. We have made the difficult decision to not move forward with your candidacy."],
  // A receipt that sounds like bad news but is not a decision.
  ["receipt", "Application received", "Thank you for applying to {co}. Please note that if you do not hear from us within two weeks, we have decided to move forward with other candidates."],
  ["receipt", "Thank you for your application", "We have received your application. Due to the high number of applicants, unsuccessful candidates may not be contacted."],
  ["receipt", "Application acknowledgement", "Thank you for applying. Should we decide not to proceed with your application, we will keep your resume on file for future opportunities."],
  // A receipt that promises an interview conditionally.
  ["receipt", "Thanks for applying to {co}", "We received your application! If selected, a recruiter will contact you to schedule an interview."],
  // A status update that mentions next steps but asks nothing.
  ["status_update", "Application update - {role}", "Thanks for your patience while we review applications. We will reach out about next steps once the hiring team has met."],
  // An offer-shaped commercial mail.
  ["other", "An exclusive offer for you", "Members get a special offer: 3 months free. Offer ends Sunday."],
  // A rejection from the employer that also lists other roles.
  ["rejection", "Your application to {co}", "Thank you for applying. We have decided to move forward with other candidates for {role}. In the meantime, here are some other open roles you might be interested in."],
  // A newsletter that uses rejection-ish words about someone else.
  ["other", "Career tips: handling rejection", "Five ways to respond when a company says 'we have decided to move forward with other candidates'. Read the article on our blog."],
  // An interview invitation with legal boilerplate at the end.
  ["interview", "Phone interview - {role}", "Hi Sam, we'd like to schedule a phone interview with you. Are you available Wednesday at 1pm? {co} is an equal opportunity employer. If you need an accommodation, please let us know."],
  // A cancellation of an interview is not a rejection on its own.
  ["status_update", "Interview rescheduled", "Hi Sam, the hiring manager is out sick, so we need to move your interview. We will send new times shortly."],
  // A filled position that is someone else's announcement.
  ["other", "Meet our new VP of Sales", "We're excited to announce that the VP of Sales position has been filled by Jordan Lee, who joins us from a leading firm. Read more on our blog."],
  // The person's own application withdrawn: a receipt of their own act, not the employer's no.
  ["status_update", "Application withdrawn", "This confirms that you have withdrawn your application for {role}. You can apply for other roles at any time."],
  // Verification inside an application receipt (the receipt is what it is).
  ["receipt", "Application received - verify your email", "Thank you for applying for {role}. We have received your application. Please verify your email address to receive status updates."],
  // An assessment invitation phrased as next steps.
  ["assessment", "Your next step with {co}", "Thanks for your interest in {role}! Your next step is to complete a short online questionnaire. It should take about 15 minutes."],
  // A rejection with the conditional sentence in it.
  ["rejection", "Your application to {role}", "Thank you for applying. We regret to inform you that we have decided to pursue other candidates. If your qualifications match a future opening, we will contact you."],
  // A rejection that names the req and is short.
  ["rejection", "Req 48812 - update", "Thank you. We have decided not to move forward with your application for requisition 48812."],
  // An internal recruiting newsletter mentioning interviews and offers.
  ["other", "Hiring trends report", "Our 2026 hiring report: offer acceptance rates rose, and the average company takes 3 weeks to schedule interviews. Download the report."],

  // ---- more uncommon wordings --------------------------------------------------
  ["rejection", "{co} application follow-up", "Thank you for your interest in {co}. Although we were impressed with your qualifications, we have selected other candidates to continue in the process."],
  ["rejection", "Your application", "We wanted to thank you for applying. This time we are going to explore other candidates, but please keep an eye on our careers page."],
  ["rejection", "Update", "Hi Sam, I wanted to close the loop: the team has decided to hire someone else for the {role} role. Thank you for all your time."],
  ["rejection", "{role}", "Thank you for considering {co}. We will not be offering you a position at this time. We hope you find the right role soon."],
  ["rejection", "Your application to {co}", "After reviewing all applicants, we have concluded that your profile does not match the requirements of the {role} role closely enough to proceed."],
  ["rejection", "Your application status", "Thanks for applying. We have decided not to continue with your application for {role}."],
  ["rejection", "{co} - Thank you", "Thank you for your interest. Your application was not successful this time. We appreciate the effort you put into it."],
  ["rejection", "Re: {role} interview", "Sam, thank you for the conversation on Tuesday. Unfortunately we've decided to go another way with this hire. Best of luck."],
  ["rejection", "Thank you for applying", "Dear Sam, we have reviewed your application and found other candidates whose experience is a closer match. We will not be considering your application further."],
  ["rejection", "{role} recruitment", "We are sorry to let you know that you were unsuccessful in being shortlisted for interview."],
  ["position_closed", "{co} - update on {role}", "We wanted to let you know that we have paused hiring for this role and have closed the position. We will repost it if it reopens."],
  ["position_closed", "Your application - position cancelled", "Unfortunately the {role} posting was cancelled due to a hiring freeze. Please feel free to apply for other open positions."],
  ["receipt", "Thank you for applying!", "Hi Sam, thanks for applying for {role}. We'll review your application, and if your experience is a match, a member of our team will reach out. If not, we'll let you know either way."],
  ["receipt", "{co}: application received", "Your application has been received. Next steps: our recruiting team will review your application, and if your qualifications fit the role, we will contact you."],
  ["receipt", "Thank you for your application", "We confirm receipt of your application for {role}. Unsuccessful applicants will be notified once the position has been filled."],
  ["receipt", "Your application to {co}", "Thanks for applying! Please note that we will keep your resume on file and consider it for other suitable openings as well."],
  ["status_update", "{role} - still reviewing", "Hi Sam, thanks for checking in. We are still interviewing candidates and expect to have an update next week."],
  ["status_update", "Your application is in review", "We wanted to let you know your application has been forwarded to the hiring manager for review."],
  ["interview", "Can we chat?", "Hi Sam, thanks for applying for {role}. Would you be available for a 20-minute call tomorrow or Thursday?"],
  ["interview", "Onsite interview details", "Your onsite interview is confirmed for Monday at 9:30 AM at our downtown office. You will meet with three members of the team."],
  ["interview", "Invitation: interview with {co}", "We'd like to invite you to interview for the {role} position. Please use the scheduling link to book a slot."],
  ["assessment", "Complete your application: assessment", "Thanks for applying to {co}. Before we can review your application, please take our 20-minute work style assessment."],
  ["assessment", "Coding challenge - {role}", "Please complete the CodeSignal coding test linked below within the next 7 days."],
  ["verification_code", "Confirm your email to apply", "Click the link to confirm your email address and continue your application for {role}."],
  ["verification_code", "Your sign-in code", "Your code is 552910. Use it to sign in to the {co} candidate portal."],
  ["offer", "Offer for {role}", "Great news! We are pleased to extend an offer of employment for the {role} position. The details are below."],
  ["other", "Your LinkedIn digest", "See who viewed your profile and the latest posts from your network."],
  ["other", "Recommended for you: 8 new roles", "Jobs similar to {role} at companies like {co}. These were recommended for you based on your activity."],
  ["other", "Thanks for registering", "Thanks for registering for the {co} virtual hiring event. Your event link is below."],
  ["other", "Last chance: 50% off", "This offer expires in 24 hours. Use code SAVE50 at checkout."],
  ["other", "Your appointment is confirmed", "Your car service appointment is confirmed for Friday at 8:00 AM."],
  ["interview", "Interview rescheduled", "Hi Sam, the hiring manager had a conflict, so your interview has been rescheduled to Thursday at 3:00 PM. The video link is unchanged."],
  ["status_update", "Interview postponed", "Hi Sam, we need to postpone your interview while the team finalizes the role. We will send new times shortly."],
  ["other", "Your interview tips are here", "Download our free guide: 10 questions to ask at the end of every interview."],
];

// Tricky negatives added in a review of the rules' broadest phrases, measured
// before the rules were narrowed for them.
R.push(
  ["receipt", "Thanks for applying to {co}", "We have received your application for {role}. Unfortunately, we are not able to respond to every applicant individually, but we review every application."],
  ["receipt", "Application received", "Thank you for applying. Please note that we are unable to offer visa sponsorship for this position. Our team will review your application shortly."],
  ["other", "Payment unsuccessful", "Thank you for your order. Your payment was unsuccessful; please update your card to keep your subscription."],
  ["status_update", "Interview cancelled", "Hi Sam, your interview for the {role} position has been cancelled because the hiring manager is travelling. We will send new times next week."],
  ["offer", "Welcome aboard!", "Hi Sam, we are pleased to offer you the {role} position. We can't wait for you to start your new job with the team."],
  ["assessment", "Complete your assessment", "Thank you for applying to {co}. Please complete the online assessment within 5 days.\n\nSign up for our careers newsletter to hear about new roles."],
  ["receipt", "Thank you for your application", "We have received your application for {role}. In the meantime, feel free to continue searching our open roles."],
  ["status_update", "Hiring timeline for {role}", "Thank you for your patience. We will not be scheduling interviews until January, when the hiring team returns. Your application is still under review."],
  ["receipt", "{co} application confirmation", "Your application has been submitted. We are not able to offer relocation assistance for this role. A recruiter will be in touch if your background matches."],
  // Second review: the next broadest phrases.
  ["interview", "Re: interview time", "Hi Sam, we found a different time that works better for the panel: Tuesday at 3 PM. Please confirm it suits you."],
  ["status_update", "Quick update on {role}", "Hi Sam, we are still interviewing other candidates this week and will be in touch soon."],
  ["status_update", "Your application", "We are continuing with other interviews this week; your application for {role} remains under review."],
  ["receipt", "Thank you for applying to {co}", "Thank you for applying. We will review all applications and contact candidates who better match the role requirements."],
  ["other", "Not the right fit?", "Not the right fit? Here are 10 similar jobs you might like at companies like {co}."],
  ["interview", "Interview update", "We regret to inform you that your interview has been rescheduled to Friday at 10 AM. The video link is unchanged."],
  ["receipt", "Application received - {role}", "We regret that we are not able to respond to each applicant personally. Thank you for applying; your application has been received."],
  ["interview", "Your interview on Monday", "We regret to inform you that we are unable to proceed with your interview on Monday because the manager is ill. Please pick another time using the link below."],
  ["offer", "Offer: {role}", "Hi Sam, we are delighted to extend an offer for the {role} position. If you decide not to accept, please let us know by Friday."],  // Third review (1 Dec 2026): look-alikes written to attack the phrases added for the
  // second held-out set, measured before those phrases were narrowed (the first version
  // read 4 of 17 right; f08f6b6 read 10; main 13). The first is an offer the older reader
  // read as a rejection that would close an application at interview.
  ["offer", "Good news", "Hi Sam, we will be extending you an offer for the {role} role. Details to follow."],
  ["interview", "Next steps", "We will be offering you an interview for the {role} position next week. Please send your availability."],
  ["receipt", "Application received", "Thank you for applying. Once we have filled this position, we will notify all applicants of the outcome."],
  ["receipt", "Thanks for applying to {co}", "Thank you for applying. If you wish to be removed from consideration at any time, reply to this email."],
  ["receipt", "Your application", "Thank you for your application. Please note we are not in a position to offer visa sponsorship for this role."],
  ["other", "We missed you!", "Sorry you did not make it to our career fair. Thank you for registering; here is the recording."],
  ["other", "Payment", "Thank you for your order. You did not proceed with the payment, so your cart is saved."],
  ["receipt", "Application received", "Thank you for applying. Positions will not be filled until the posting closes on 15 January."],
  ["receipt", "Thanks for applying", "Thank you for applying. If selected for an interview, a recruiter will contact you."],
  ["other", "Showroom", "Thanks for your interest! We'd love to have you in for a tour of our new showroom this weekend."],
  ["other", "20% off", "We're pleased to offer you 20% off your next order. Thank you for being a customer."],
  ["other", "Upgrade", "We'd love to offer you the chance to upgrade to Premium. Thank you for your interest."],
  ["other", "Your fitness challenge is ready", "Your 30-day fitness challenge is ready! Start today."],
  ["other", "Typing test", "Take our free typing test and see how fast you are."],
  ["recruiter_inquiry", "Opportunity", "Hi Sam, I came across your profile and I'm hiring for a {role} at {co}. Are you open to a quick chat? If not, no worries, I'll be in touch about future roles."],
  ["other", "Exchange rates", "The exchange rate is not in your favor this week. Thank you for using our service."],
  ["receipt", "Application received", "Thank you for applying. We will not be hiring for this role until the new year, but your application has been received."],
);

// HELD OUT: written after the rules above were tuned on R, and measured once
// before any rule was changed for them (docs/completion/fc-mail.md gives
// that first reading). New wordings only; none is a rewording of R.
const H = [
  ["rejection", "Regarding your {role} application", "Hi Sam, thank you for your interest in {co}. Our team has reviewed your application carefully, and we have decided to focus on candidates with more direct industry experience."],
  ["rejection", "{co} | {role}", "Thank you for applying. This email is to inform you that the hiring team has decided against moving forward with your application."],
  ["rejection", "Update on {role}", "Sam, I appreciate your patience. The manager has opted for a candidate who has more experience with our systems. I'll be sure to reach out if something else opens up."],
  ["rejection", "Your application", "We have now reached a decision regarding the {role} vacancy and I am sorry to say that on this occasion you have not been successful."],
  ["rejection", "{co} hiring decision", "Thank you for your time interviewing with us. We've concluded our search and have extended an offer to another finalist."],
  ["rejection", "Application outcome", "Thank you for applying to {co}. Unfortunately, we are unable to progress your application at this stage."],
  ["rejection", "About your application", "We have reviewed your submission and your application will not be moving to the next stage."],
  ["rejection", "{role} - {co}", "Thank you for your application. Regrettably, we will not be pursuing your candidacy further at this time."],
  ["rejection", "Thanks for your time", "Hi Sam, thanks for chatting with us last week. After discussing as a team, we don't think it's the right match right now. We'll keep you in mind for future roles."],
  ["rejection", "Your candidacy at {co}", "Please accept our thanks for your interest. Your candidacy for the {role} position has been closed and you will not progress further in the process."],
  ["rejection", "{co} Careers: Update", "Your application for {role} was reviewed and has not been selected for further consideration."],
  ["rejection", "Outcome of your interview", "Thank you for attending the panel interview. The panel has recommended another applicant for appointment to the position."],
  ["position_closed", "{role} requisition update", "Thank you for applying. Due to a shift in priorities, the {role} requisition has been cancelled and we will not be moving forward with any candidates."],
  ["position_closed", "Position no longer open", "Hello Sam, the {role} position you applied for is no longer open because the department has been restructured. Thank you for your interest in {co}."],
  ["position_closed", "Update on your application", "We are writing to let you know the role you applied for has been withdrawn due to internal changes. We appreciate your interest."],
  ["receipt", "We received your application for {role}", "Hi Sam, this is an automated confirmation that your application for {role} reached us. If your profile fits what we need, someone will get in touch."],
  ["receipt", "Application submitted", "Thanks! Your application to {co} has been submitted. Please do not reply to this message."],
  ["receipt", "Thank you, Sam", "We appreciate your interest in {co} and confirm we have your application. If you are not selected, you may not hear back from us, but we will keep your information on file."],
  ["receipt", "{co} - Thank you for applying", "Thank you for applying for the {role} position. Should your experience be a match, a recruiter will contact you to discuss next steps. If we do not proceed, we will notify you by email."],
  ["receipt", "Confirmation: {role}", "Your application has been received. Our talent acquisition team will review all applications after the posting closes."],
  ["receipt", "Thanks for applying to {co}!", "We got your application for {role}. We review applications on a rolling basis and will contact applicants whose experience matches our needs."],
  ["status_update", "Where things stand", "Hi Sam, a quick update: we are still in the interview process for the {role} role and hope to wrap up by the end of next week. Thanks for your patience."],
  ["status_update", "{role}: update", "Your application is currently being reviewed by the hiring committee. We will contact you once the review is complete."],
  ["status_update", "Application in progress", "Thank you for your patience. The {role} search has been delayed due to the holidays, and we expect to resume reviewing applications in January."],
  ["interview", "Phone interview with {co}", "Hello Sam, I'd like to set up a 30-minute phone interview to talk about the {role} role. Please let me know a few times that work for you this week."],
  ["interview", "Interview scheduling - {role}", "We are pleased to invite you to the next round of interviews for {role}. Please use the link below to choose a time slot."],
  ["interview", "Your video interview is booked", "Your video interview with the {co} team has been confirmed for Thursday at 1:00 PM. A calendar invitation is attached."],
  ["interview", "{role} next steps", "Hi Sam, the team enjoyed reviewing your background and would like to bring you in for an in-person interview. What does your availability look like next week?"],
  ["recruiter_inquiry", "Exciting opportunity", "Hi Sam, I'm a recruiter at {co} and your experience caught my eye. We're hiring a {role}; would you be open to a short call to learn more?"],
  ["recruiter_inquiry", "Role at {co}", "Hello Sam, I found your resume online and thought you might be a fit for a {role} opening. Are you open to hearing more?"],
  ["assessment", "{co} assessment: action needed", "Thank you for applying for {role}. Please complete the online assessment sent to you by our partner within 3 days to continue."],
  ["assessment", "Complete your skills test", "As the next step in the hiring process, you are invited to complete a skills test. The test link will expire in 5 days."],
  ["assessment", "One more step", "To move forward, please complete a brief situational judgment questionnaire. It takes 20 minutes."],
  ["verification_code", "Verify your account", "Use this code to verify your {co} candidate account: 448201."],
  ["verification_code", "Your login code", "Your career portal login code is 713550. Do not share this code."],
  ["offer", "Offer letter for {role}", "Hi Sam, congratulations! Attached is your offer letter for the {role} position. Please sign and return it by next Friday."],
  ["offer", "Great news from {co}", "We are delighted to extend you an offer to join {co} as {role}. Let's schedule a call to discuss the details."],
  ["other", "Your job search, simplified", "Upload your resume once and apply to hundreds of jobs. Sign up free today."],
  ["other", "Top companies hiring now", "See 25 companies hiring for roles like {role}, including {co}. Apply before these openings close."],
  ["other", "Order confirmed", "Thanks for your order! We received your payment and your items will ship soon."],
  ["other", "Re: weekend plans", "Sounds good, let's meet at 10. Are you available to grab coffee after?"],
  ["other", "Invitation: alumni networking night", "Join fellow alumni for an evening of networking with local employers. RSVP by Friday."],
  ["other", "Your application for a credit card", "Thank you for applying for the Rewards card. We have received your application and will make a decision within 7 days."],
];

/** The held-out set, filled the same way. */
export function heldOutCorpus() {
  return H.map(([label, subject, body], i) => {
    const co = CO[(i * 4 + 3) % CO.length];
    const role = ROLE[(i * 5 + 2) % ROLE.length];
    const fill = (s) => s.replaceAll("{co}", co).replaceAll("{role}", role);
    return { id: 1001 + i, label, subject: fill(subject), body: fill(body), company: co, role };
  });
}

// SECOND HELD-OUT SET (H2): 122 messages written on 1 Dec 2026 after every
// rule above was tuned (on R, and on H once it was spent), committed before
// it was read by any reader, and measured once before any rule was changed
// for it (docs/completion/fc-mail.md gives that first reading). New wordings
// only: uncommon rejections, conditional receipts, cancellations, footers and
// quoted replies, and look-alikes from outside hiring.
const H2 = [
  // ---- rejections, uncommon wordings --------------------------------------
  ["rejection", "Your application for {role}", "Hi Sam,\n\nWe've made the difficult decision to close your application for the {role} position. Thank you for the effort you put into applying.\n\nKind regards,\nPeople Team | {co}"],
  ["rejection", "{co} - application update", "Thank you for your interest. Your profile was reviewed by the hiring manager, who has decided to explore other profiles that are a closer match for the team's needs."],
  ["rejection", "Re: {role}", "Hi Sam, I wanted to personally let you know that we've gone in another direction for the {role} position. It was great getting to know you, and I hope our paths cross again."],
  ["rejection", "Your application to {co}", "Dear Sam,\n\nThank you for applying. On this occasion we won't be taking your application forward.\n\nBest wishes,\nRecruitment"],
  ["rejection", "{role} vacancy", "Dear Sam, thank you for your application. Sadly, we are unable to take your application any further. We wish you every success."],
  ["rejection", "Application reference 48213", "Dear Sam,\nThank you for applying for the post of {role}. We regret that on this occasion your application has not been taken forward to interview.\nYours sincerely,\nHR Services"],
  ["rejection", "{co} hiring update", "Hello Sam, the hiring team has decided you are not a match for the {role} role at this time. We appreciate your interest and encourage you to keep an eye on our careers page."],
  ["rejection", "Application status change", "The status of your application for {role} has changed to 'Rejected'. Log in to the candidate portal to view your applications."],
  ["rejection", "Your {role} application", "Thank you for your interest in the {role} position. After reviewing your qualifications, we have determined that your skills and experience are not the best match for the requirements of this position."],
  ["rejection", "Thanks for Tuesday", "Hi Sam - thanks for your time on Tuesday. We're going to hold out for someone with deeper Kubernetes experience, so we won't be moving to the next round with you. Best of luck!"],
  ["rejection", "{role} selection", "After reviewing all of the applications, the selection committee did not select you for an interview. Thank you for your interest in {co}."],
  ["rejection", "closing the loop", "Hey Sam, just wanted to close the loop - we ended up hiring someone else for the {role} spot. Really appreciate you coming in to meet everyone."],
  ["rejection", "Your application with {co}", "We appreciate your interest. We will not be extending an invitation to the next stage of our process for the {role} role."],
  ["rejection", "Screening outcome", "Thank you for applying. Following the initial screening, your application did not progress to the next stage."],
  ["rejection", "Your assessment results", "Thank you for completing the assessment for {role}. Based on your results, we are unable to continue with your application."],
  ["rejection", "{co}: {role}", "This is to let you know we are no longer considering your application for the {role} opening. Thank you for your time."],
  ["rejection", "News on your application", "Hi Sam, I'm afraid it's not good news this time - the team has chosen to proceed with another applicant whose experience is closer to the brief. Thanks so much for your interest."],
  ["rejection", "{role} (Req #48213)", "Your application for {role} (Req #48213) was not successful. We thank you for considering {co}."],
  ["rejection", "Application declined", "Dear Sam, we have decided to decline your application for the {role} position. We wish you well in your search."],
  ["rejection", "Post of {role}", "Dear Sam,\nIt is with regret that I write to inform you that your application for the post of {role} has been unsuccessful.\nYours sincerely,\nHuman Resources"],
  ["rejection", "Hiring decision: {role}", "Thank you for your patience. We have made a hiring decision for the {role} role, and unfortunately it was not in your favor."],
  ["rejection", "About your interview", "Thank you for interviewing with us. The team felt that other candidates' experience was a stronger match for this role, so we will not be moving ahead with your application."],
  ["rejection", "Minimum qualifications", "We appreciate your interest, but you do not meet the minimum qualifications for this position, and your application will not be considered further."],
  ["rejection", "Notice of Results", "Your application status for {role}: Not Referred. You were rated ineligible for this position because you did not meet the specialized experience requirement."],
  ["rejection", "{co} candidate update", "You have been removed from consideration for the {role} position. Thank you for your interest in joining our team."],
  ["rejection", "Thank you, Sam", "Thank you for the time you spent with us over the last few weeks. I'm sorry to tell you that we won't be able to offer you the role. I'd be happy to share feedback if helpful."],
  ["rejection", "{role}", "Hi Sam, thanks for chatting with the team. We've decided to move on with other folks for this one, but we really enjoyed the conversation."],
  ["rejection", "Your application to {co}", "Dear Sam,\n\nThank you for your interest in {co} and for taking the time to apply for the {role} position.\n\nWe received a large number of applications. After careful review, the team has decided not to proceed with your application.\n\nIf you have any questions, feel free to reach out. We'd love to stay in touch and encourage you to apply for future roles.\n\nWarm regards,\nTalent Acquisition\n\nThis email and any attachments are confidential. If you are not the intended recipient, please notify the sender and delete it."],
  ["rejection", "Update: {role}", "Thank you for applying. Your application was not chosen for this opportunity. We encourage you to explore our other openings."],
  ["rejection", "Thank you for applying to {role}", "Thank you for applying to {role}. We have filled this position.\n\nBelow are other jobs you may be interested in:\nSenior Analyst - Remote\nOperations Lead - Denver\n\nUnsubscribe from these emails"],
  ["rejection", "Interview outcome", "Dear Sam, thank you for attending interview. Unfortunately, you have not been successful following your interview on this occasion."],
  ["rejection", "{co} | Interview decision", "We're sorry to say the hiring manager has chosen not to move you forward to an interview for the {role} role."],
  ["rejection", "Your application", "Thank you for your application for {role}. Your application did not make it through to the next round. We wish you the very best."],
  ["rejection", "{co} application", "After reviewing your application, we feel there are other candidates more suited to the role. Thank you for your interest."],
  ["rejection", "Re: Checking in", "Hi Sam,\nThanks for following up, and sorry for the delay. The team has decided to go with an internal hire for this role.\nAll the best,\nDana\n\nOn Mon, Nov 23, Sam wrote:\n> Hi Dana, just checking in on the status of my application for the {role} position."],
  ["rejection", "Your application to {co}", "Thank you for your application. Unfortunately, we are not in a position to invite you to interview for this vacancy."],
  ["rejection", "{role} and another idea", "Hi Sam, while we won't be moving forward with you for {role}, we think you could be a fit for our Associate Analyst opening. Would you like us to consider you for it?"],

  // ---- the job itself closed, cancelled, withdrawn --------------------------
  ["position_closed", "{role} update", "Thank you for applying. The {role} opening has been put on permanent hold and will not be filled. We appreciate your interest in {co}."],
  ["position_closed", "Requisition closed", "We have made the decision to close the requisition for {role} without filling it. Thank you for your time and interest."],
  ["position_closed", "Your application to {co}", "Due to budget cuts, funding for the {role} position was not approved, so we will not be hiring for it. We are sorry for any inconvenience."],
  ["position_closed", "Job posting cancelled", "This job posting has been cancelled by the employer. Your application will not be reviewed."],
  ["position_closed", "{role} at {co}", "The hiring manager has decided not to move forward with filling the {role} role at this time. Thank you for applying."],
  ["position_closed", "{role} vacancy withdrawn", "We regret to inform you that the {role} vacancy has been withdrawn. Thank you for your interest."],
  ["position_closed", "Position update", "The position you applied for has been closed and is no longer accepting candidates; no hire was made."],
  ["position_closed", "Post of {role}", "Following a reorganisation, the post of {role} will not be recruited to. Thank you for applying."],

  // ---- receipts, conditional language included --------------------------
  ["receipt", "Thanks for applying, Sam", "We'll be in touch if your skills and experience are a good match for the {role} role."],
  ["receipt", "Application received: {role}", "Thank you for your application. Due to the high volume of applications, only shortlisted candidates will be contacted."],
  ["receipt", "Your application to {co}", "Thank you for applying for {role}. If you haven't heard from us within two weeks, unfortunately your application has not been successful on this occasion."],
  ["receipt", "We have your application", "Thanks for applying to {co}. If we feel your background is a match, a member of our team will reach out. Otherwise, we'll keep your resume on file."],
  ["receipt", "What happens next", "Thanks for applying! Here's what happens next: our recruiters review every application. If there's a match, you'll hear from us about next steps."],
  ["receipt", "Application submitted: {role}", "Your application has been successfully submitted for {role}. You can track its status in your candidate profile."],
  ["receipt", "Job ID 77341", "This message confirms receipt of your application for Job ID 77341. Please do not reply to this email."],
  ["receipt", "Thank you for your application", "Thank you for submitting your application. Please allow 2-3 weeks for review. Unsuccessful applicants will be notified by email."],
  ["receipt", "{co}: application received", "We received your application. In the event that we decide not to proceed, we will let you know by email."],
  ["receipt", "Your application is with us", "Thank you for your interest in {co}. Your application is now with our recruitment team. Please note that if you are not successful, we may not be able to provide individual feedback."],
  ["receipt", "Application received!", "Application received! Want to stand out? Complete your profile to increase your chances with {co}."],
  ["receipt", "{role} application", "Thank you for applying to {role}. Should you not be selected for an interview, we'll retain your details for future vacancies."],
  ["receipt", "Thanks for your application to {co}", "Hi Sam, thanks for your application to {co}. We're reviewing applications now and expect to make decisions over the next few weeks. Whatever the outcome, we'll let you know."],
  ["receipt", "Your application was sent to {co}", "Your application was sent to {co}. Good luck! The employer may contact you directly."],
  ["receipt", "Application under review", "We have received your application and it is under review. Candidates who do not meet the minimum requirements will not be contacted."],
  ["receipt", "Thanks for applying", "Thank you for applying. Unfortunately, due to the high number of applications, we cannot provide feedback to unsuccessful candidates. We will contact you if you are shortlisted."],
  ["receipt", "Application complete", "Your application for {role} is complete. Note: if your application is unsuccessful, your data will be deleted after 6 months in line with our privacy policy."],
  ["receipt", "Next: hiring manager review", "Thank you for applying; the next step is a review by the hiring manager. We aim to respond to everyone, whether or not they are selected."],

  // ---- status updates, cancelled interviews ---------------------------------
  ["status_update", "Interview cancelled", "Your interview scheduled for Wednesday has been cancelled. Our recruiter will contact you to arrange a new date."],
  ["status_update", "{role} on hold", "The {role} role is temporarily on hold while we review headcount. We'll reach out once it reopens."],
  ["status_update", "Your application has moved", "Your application has moved to the 'Hiring Manager Review' stage. No action is needed from you."],
  ["status_update", "Timeline", "We're still reviewing applications and expect to make decisions by the 15th. Thank you for your patience."],
  ["status_update", "Sorry for the silence", "Hi Sam, apologies for the radio silence - we haven't made a decision yet; the hiring manager has been out. I'll update you next week."],
  ["status_update", "Panel postponed", "The interview panel for {role} has been postponed; no action is needed from you right now. We'll share new dates soon."],
  ["status_update", "Status: In Review", "Your application status changed to: In Review. Thank you for your interest in {co}."],
  ["status_update", "Tomorrow's phone screen", "Hi Sam, unfortunately, we need to cancel tomorrow's phone screen due to an emergency. I'll send new times soon."],

  // ---- interviews -----------------------------------------------------------
  ["interview", "Quick chat?", "Hi Sam, thanks for applying for {role}. Could you hop on a quick call Thursday or Friday afternoon to chat about the role?"],
  ["interview", "Virtual onsite - {role}", "We'd like to invite you to a virtual onsite consisting of four 45-minute sessions. Please share your availability for the week of the 14th."],
  ["interview", "Interview confirmed", "Your interview is confirmed: Monday, 10:30 AM ET. The Zoom link is below. Please join five minutes early."],
  ["interview", "Meet the hiring manager", "The hiring manager would like to meet you. Please book a slot using the scheduling link below."],
  ["interview", "Reminder: interview tomorrow", "Reminder: your interview with {co} is tomorrow at 2 PM. Ask for Jordan at the front desk."],
  ["interview", "Shortlisted for interview", "Congratulations! You've been shortlisted for interview for the {role} post. Interviews will be held on 12 March; please confirm your attendance."],
  ["interview", "Final round", "Hi Sam, great news - we'd love to have you in for a final round with our VP of Engineering. Does next Tuesday morning work?"],
  ["interview", "Screening call", "Please reply with a few times you're free for a 20-minute screening call with our recruiter about the {role} position."],
  ["interview", "Introductory call", "Hi Sam, thanks for applying. I'd like to schedule a brief introductory call to discuss your background and the {role} role."],
  ["interview", "Invitation: Panel interview - {role}", "You're invited: Panel interview for {role}. When: Tue Dec 8, 11am - 12pm. Where: Google Meet."],
  ["interview", "Technical interview", "Following your phone screen, we'd like to move you forward to a technical interview. Please choose a time that suits you."],
  ["interview", "Re: Wednesday", "Unfortunately the time we proposed no longer works for the panel; could you do Wednesday at 4 instead?"],

  // ---- recruiters writing first -----------------------------------------------
  ["recruiter_inquiry", "{role} search", "Hi Sam, I came across your profile on LinkedIn and I'm working on a {role} search for a client in Denver. Would you be interested in learning more?"],
  ["recruiter_inquiry", "Opportunity at {co}", "I'm reaching out from {co}'s talent team about a {role} opening that seems aligned with your background. Open to a conversation?"],
  ["recruiter_inquiry", "Contract role", "Are you currently exploring new opportunities? I have a contract {role} role, 6 months, fully remote. Let me know if you'd like details."],
  ["recruiter_inquiry", "Connecting", "Hi Sam, our agency places operations professionals across the Midwest. I'd love to connect and learn about your goals for your next role."],
  ["recruiter_inquiry", "Saw your resume", "Saw your resume on Indeed - we have an immediate opening for a {role}. Interested?"],
  ["recruiter_inquiry", "Quick question", "Quick question - would you consider a move to a {role} position at a fast-growing startup? Happy to share more."],

  // ---- assessments ----------------------------------------------------------
  ["assessment", "HackerRank challenge", "You have been invited to complete a HackerRank challenge for {role}. The challenge expires in 72 hours."],
  ["assessment", "Video questions", "Please record your answers to the following five questions using our video interview platform by Friday."],
  ["assessment", "Personality questionnaire", "As part of our process, we ask all applicants to complete a personality questionnaire. Click the link below to begin."],
  ["assessment", "Your coding exercise", "Your coding exercise for {role} is ready. You'll have 90 minutes once you start."],
  ["assessment", "Reminder: assessment incomplete", "Reminder: your assessment for {role} is still incomplete. Please finish it before the deadline on Nov 30."],
  ["assessment", "Case study", "Please complete the take-home case study attached and send it back within one week."],
  ["assessment", "Next step", "Next step: a cognitive ability test from our assessment partner. Please complete it within 48 hours."],
  ["assessment", "Typing test", "We'd like you to complete a short typing test as part of your application for {role}."],
  ["assessment", "Action required", "Action required: complete your pre-employment assessment for {co}."],

  // ---- codes ------------------------------------------------------------------
  ["verification_code", "Your one-time passcode", "Your one-time passcode is 904211. It expires in 10 minutes."],
  ["verification_code", "Confirm your email", "Confirm your email address to finish creating your {co} careers account: click the link below."],
  ["verification_code", "Verification code", "Here is your verification code: 338102. Enter it on the {co} careers site."],
  ["verification_code", "Verify your phone", "Enter 6142 to verify your phone number for your candidate profile."],
  ["verification_code", "Security code", "Security code for your Workday account at {co}: 781204."],
  ["verification_code", "Activate your account", "Please verify your email to activate your job seeker account with {co}."],

  // ---- offers -----------------------------------------------------------------
  ["offer", "Good news!", "Hi Sam, I'm thrilled to let you know the team would like to offer you the {role} role! I'll send the formal paperwork tomorrow."],
  ["offer", "Post of {role}", "Dear Sam, we are pleased to offer you the post of {role}. Please find your contract of employment attached."],
  ["offer", "Conditional offer of employment", "Subject to a satisfactory background check, we are pleased to offer you employment as {role} with {co}."],
  ["offer", "Your offer is ready", "Your offer is ready to review in our candidate portal. Please accept by Monday."],
  ["offer", "Following our call", "As discussed on the phone, we'd love to bring you on as {role} at a base salary of $82,000. Written offer to follow."],
  ["offer", "About the salary", "Hi Sam, unfortunately we couldn't meet your full salary ask, but we're pleased to offer you the {role} role at $90,000."],

  // ---- unrelated: alerts, newsletters, look-alikes -----------------------------
  ["other", "12 new jobs for Data Analyst", "New jobs for 'Data Analyst' in Austin: 12 new results. Senior Data Analyst at {co}, Analyst II at Harborline Shipping. View all jobs."],
  ["other", "This week at {co}", "This week at {co}: our CEO on the future of logistics, plus a look at how we hire. Read more on our blog."],
  ["other", "Companies like {co} are hiring", "See salaries and reviews for companies like {co} that are hiring now."],
  ["other", "Bounce back from rejection", "Got a 'we regret to inform you' email? Here's how to bounce back and land your next interview. Read the guide."],
  ["other", "Your weekly job digest", "5 jobs match your saved search for {role}. Apply early to stand out."],
  ["other", "Welcome to our Talent Community", "Thanks for joining the {co} Talent Community! We'll share new roles that match your interests."],
  ["other", "Webinar: ace your next interview", "Join our free webinar on interview skills. Register now to save your seat."],
  ["other", "An employer viewed your resume", "Your resume was viewed by an employer. Keep your profile up to date to get noticed."],
  ["other", "dinner friday", "Hi Sam, unfortunately I can't make dinner Friday - can we do Saturday instead?"],
  ["other", "Your mortgage pre-approval", "Your application for a mortgage pre-approval has been declined. You may request a copy of the credit report used."],
  ["other", "Rental application", "Thank you for applying for the apartment at 12 Elm St. Unfortunately, your rental application was not approved."],
  ["other", "Closing soon", "The job you saved, {role} at {co}, closes in 2 days. Apply now."],
  ["other", "Who viewed your profile", "5 people from {co} viewed your profile this week."],
  ["other", "Scholarship decision", "Unfortunately, your scholarship application was unsuccessful this year. We encourage you to apply again next cycle."],
  ["other", "Career fair this week", "Recruiting events near you this week: the {co} career fair on Tuesday. RSVP to reserve your spot."],
];

/** The second held-out set (H2), filled with its own cycle of employers and roles. */
export function heldOut2Corpus() {
  return H2.map(([label, subject, body], i) => {
    const co = CO[(i * 2 + 5) % CO.length];
    const role = ROLE[(i * 11 + 4) % ROLE.length];
    const fill = (s) => s.replaceAll("{co}", co).replaceAll("{role}", role);
    return { id: 2001 + i, label, subject: fill(subject), body: fill(body), company: co, role };
  });
}

/** The corpus, each wording under one employer and one role, cycled. */
export function mailCorpus() {
  return R.map(([label, subject, body], i) => {
    const co = CO[i % CO.length];
    const role = ROLE[(i * 7) % ROLE.length];
    const fill = (s) => s.replaceAll("{co}", co).replaceAll("{role}", role);
    return { id: i + 1, label, subject: fill(subject), body: fill(body), company: co, role };
  });
}

export const LABELS = ["rejection", "position_closed", "receipt", "status_update", "interview", "recruiter_inquiry", "assessment", "verification_code", "offer", "other"];
