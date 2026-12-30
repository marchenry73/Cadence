// Localisation. English lives here as the base and the fallback; other
// languages are separate modules loaded on demand, so a user only ever
// downloads the language they chose.
export const LANGS = [
  { code: 'en', label: 'English',   native: 'English' },
  { code: 'es', label: 'Spanish',   native: 'Español' },
  { code: 'zh', label: 'Chinese',   native: '简体中文' },
  { code: 'hi', label: 'Hindi',     native: 'हिन्दी' },
  { code: 'ar', label: 'Arabic',    native: 'العربية' },
  { code: 'pt', label: 'Portuguese',native: 'Português' },
  { code: 'fr', label: 'French',    native: 'Français' },
  { code: 'de', label: 'German',    native: 'Deutsch' },
  { code: 'ru', label: 'Russian',   native: 'Русский' },
  { code: 'ja', label: 'Japanese',  native: '日本語' }
];

const RTL = new Set(['ar']);

export const EN = {
  'nav.today': 'Today', 'nav.calendar': 'Calendar', 'nav.tasks': 'Tasks',
  'nav.goals': 'Goals', 'nav.team': 'Team', 'nav.settings': 'Settings',
  'nav.review': 'Review',

  'app.today': 'Today', 'app.tomorrow': 'Tomorrow', 'app.yesterday': 'Yesterday', 'app.now': 'Now',
  'app.skip': 'Skip to content',
  // n is always 2 or more, but plural forms differ past that (Russian 2-4
  // vs 5+), so the number sits after a label instead of before "days".
  'app.streakToast': 'Day streak: {n} — keep it alive',
  'app.offline': 'Offline', 'app.syncing': 'Syncing', 'app.synced': 'Synced',
  'app.pending': '{n} waiting to sync', 'app.loading': 'Loading',
  'app.dropped': '{n} not saved', 'app.syncError': 'Sync failed',
  'app.droppedTitle': 'Changes that could not be saved',
  'app.droppedBody': 'The server refused these, so they were not kept. Nothing here is recoverable — if you still want them, make the change again.',
  // An acknowledgement (got it), not a word for discard. The changes are already
  // gone, and a word meaning "throw away" reads as if tapping deletes them.
  'app.droppedAck': 'Dismiss',
  'boot.failOffline': 'Cadence could not load while offline. It will start by itself once you are back online.',
  'boot.failBody': 'Cadence could not start. Check your connection and try again.',

  'common.add': 'Add', 'common.save': 'Save', 'common.cancel': 'Cancel',
  'common.delete': 'Delete', 'common.close': 'Close', 'common.done': 'Done',
  'common.edit': 'Edit', 'common.new': 'New', 'common.search': 'Search',
  'common.retry': 'Retry', 'common.yes': 'Yes', 'common.no': 'No',
  'common.none': 'None', 'common.all': 'All', 'common.back': 'Back',
  'common.optional': 'optional', 'common.minutes': 'min', 'common.hours': 'h',

  'today.committed': 'Committed', 'today.open': 'Open', 'today.nextUp': 'Next up',
  'today.nothingLeft': 'Nothing left scheduled today',
  'today.startFocus': 'Start focus', 'today.push': '+15m',
  'today.blocks': '{n} blocks', 'today.yourDay': 'Your day',
  'today.freeTime': 'Free time', 'today.suggest': 'Fill this gap',
  'today.empty': 'A clear day. Add a block or pull a task in.',
  'today.in': 'in {t}', 'today.nowRunning': 'Running now',
  // Time remaining in the running block ("25m left") on the hero card.
  'today.left': '{t} left',
  'today.planDay': 'Plan this day',
  'today.streak': 'Day streak', 'today.todayLower': 'today',
  // Deliberately names the three things that count, because opening the
  // app is not one of them and a stuck 0 otherwise looks like a bug.
  'today.streakHow': 'Confirm a block, finish a task or a focus session',

  'block.new': 'New block', 'block.edit': 'Edit block', 'block.title': 'Title',
  'block.category': 'Category', 'block.start': 'Starts', 'block.end': 'Ends',
  'block.notes': 'Notes', 'block.image': 'Image', 'block.addImage': 'Add image',
  'block.removeImage': 'Remove image', 'block.skipOnce': 'Skip just today',
  'block.overlap': 'Overlaps {title}', 'block.routine': 'Routine',
  'block.editOnce': 'Editing today only', 'block.uploading': 'Uploading',
  'block.imageRepeats': 'Repeating blocks can’t hold an image. To add one, edit a single day.',
  'block.imageDropped': 'Repeating blocks can’t hold an image, so saving will remove this one.',

  'task.new': 'New task', 'task.edit': 'Edit task', 'task.title': 'Title',
  'task.due': 'Due', 'task.importance': 'Importance', 'task.urgency': 'Urgency',
  'task.estimate': 'Estimate', 'task.open': 'Open', 'task.done': 'Done',
  'task.overdue': 'Overdue', 'task.empty': 'No tasks here yet',
  'task.schedule': 'Put on the calendar', 'task.swipeHint': 'Swipe a task to complete it',

  'goal.new': 'New goal', 'goal.edit': 'Edit goal', 'goal.title': 'Title',
  'goal.area': 'Area', 'goal.horizon': 'Horizon', 'goal.target': 'Target date',
  'goal.why': 'Why it matters', 'goal.progress': 'Progress',
  'goal.milestones': 'Milestones', 'goal.addMilestone': 'Add milestone',
  'goal.checkins': 'Check-ins', 'goal.addCheckin': 'Add check-in',
  'goal.empty': 'No goals yet', 'goal.stale': 'No check-in in two weeks',
  'goal.nextStep': 'Next step', 'goal.toTask': 'Make it a task',
  // Hours booked against a goal this week, on each goal card ("3h this week").
  'goal.thisWeek': '{t} this week',

  'cal.week': 'Week', 'cal.month': 'Month', 'cal.agenda': 'Agenda',
  'cal.today': 'Today', 'cal.empty': 'Nothing scheduled',
  'cal.agendaEmpty': 'Nothing scheduled in the next three weeks.',
  'cal.prevWeek': 'Previous week', 'cal.nextWeek': 'Next week',
  'today.markDone': 'Mark done', 'today.markNotDone': 'Mark not done',
  'task.steps': 'Steps', 'task.addStep': 'Add a step',
  'set.catColor': 'Colour',
  'color.coral': 'Coral', 'color.amber': 'Amber', 'color.plum': 'Plum', 'color.moss': 'Moss',
  'color.brick': 'Brick', 'color.teal': 'Teal', 'color.violet': 'Violet', 'color.blue': 'Blue',
  'color.rose': 'Rose', 'color.olive': 'Olive', 'color.rust': 'Rust', 'color.stone': 'Stone',
  'task.markDone': 'Mark done', 'task.markNotDone': 'Mark not done',
  'block.repeats': 'Repeats', 'block.repeatsHint': 'Pick days to make this a routine',
  'cal.prevMonth': 'Previous month', 'cal.nextMonth': 'Next month',
  'cal.weekShape': 'Where this week goes',
  'cal.emptyWeek': 'Nothing scheduled this week yet — add a block or a routine and it will show up here.',

  'team.title': 'Team', 'team.create': 'Create a workspace',
  'team.join': 'Join with a code', 'team.code': 'Join code',
  'team.members': 'Members', 'team.role': 'Role', 'team.leave': 'Leave workspace',
  'team.none': 'You are working solo. Create a workspace to plan with others.',
  'team.remove': 'Remove from workspace', 'team.busy': 'Busy until {t}',
  'team.free': 'Free', 'team.owner': 'Owner', 'team.admin': 'Admin',
  'team.member': 'Member', 'team.viewer': 'Viewer',
  'team.personalStays': 'Your personal data stays private. Only workspace members see each other\u2019s schedule.',

  'set.appearance': 'Appearance', 'set.theme': 'Theme', 'set.dark': 'Dark',
  'set.light': 'Light', 'set.system': 'System', 'set.accent': 'Accent', 'set.density': 'Density',
  'set.comfortable': 'Comfortable', 'set.compact': 'Compact',
  'set.language': 'Language', 'set.clock24': '24-hour clock',
  'set.weekStart': 'Week starts', 'set.focusWindow': 'Focus hours',
  'set.focusHint': 'The calendar always shows the full 24 hours. These hours are just highlighted.',
  'set.haptics': 'Vibration', 'set.reminders': 'Reminders',
  'set.categories': 'Categories', 'set.addCategory': 'Add category',
  'set.account': 'Account', 'set.workspace': 'Workspace',
  'set.support': 'Support', 'set.data': 'Your data', 'set.export': 'Export everything',
  'set.storage': 'Image storage', 'set.signOut': 'Sign out',
  'set.signOutPending': 'Changes not uploaded yet: {n}. They stay on this device and upload the next time you sign in here.',
  'set.deleteAccount': 'Delete my account and data',
  'set.deleteWarn': 'This erases your account, every block, task, goal and image. It cannot be undone.',
  'set.deleteConfirm': 'Type DELETE to confirm',
  'set.version': 'Version', 'set.sync': 'Sync',

  'sup.title': 'Support', 'sup.kind': 'What is this about?',
  'sup.support': 'I need help', 'sup.feedback': 'An idea', 'sup.bug': 'Something is broken',
  'sup.subject': 'Subject', 'sup.body': 'Details', 'sup.send': 'Send',
  'sup.sent': 'Sent. We read every one of these.',
  'sup.diag': 'A bug report attaches your app version, device and recent errors.',
  'sup.history': 'Your messages',

  'auth.signIn': 'Sign in', 'auth.signUp': 'Create account',
  'auth.email': 'Email or username', 'auth.emailOnly': 'Email',
  'auth.password': 'Password', 'auth.username': 'Username',
  'auth.name': 'Your name', 'auth.forgot': 'Forgot password',
  'auth.reset': 'Send reset link', 'auth.haveAccount': 'I already have an account',
  'auth.noAccount': 'Create an account', 'auth.tagline': 'Plan your day, see your week.',
  'auth.checking': 'Checking', 'auth.taken': 'Taken', 'auth.free': 'Available',
  'auth.continueGuest': 'Continue as guest',
  'auth.or': 'or', 'auth.google': 'Continue with Google',
  'auth.checkEmail': 'Check your email',
  'auth.confirmEmail': 'Check your email to confirm, then sign in',
  'auth.setPassword': 'Set a new password', 'auth.newPassword': 'New password',
  'auth.repeatPassword': 'Repeat the new password',
  'auth.passwordShort': 'Use at least 8 characters',
  'auth.passwordMismatch': 'The two passwords are not the same',
  'auth.passwordSaved': 'Password changed',
  'auth.linkExpired': 'That link has expired or was already used. Ask for a new one here.',
  'auth.badLogin': 'Wrong email, username or password',
  'auth.noUser': 'No account with that username',
  'auth.usernameRule': 'Username: 3–20 of a–z, 0–9 and _',
  'auth.usernameTaken': 'That username is taken',
  'auth.emailTaken': 'That email already has an account. Sign in, or reset the password.',
  'auth.badEmail': 'Enter a full email address',
  'auth.weakPassword': 'Choose a stronger password',
  'auth.samePassword': 'Choose a password different from the old one',
  'auth.tooMany': 'Too many tries. Wait a minute, then try again.',
  'msg.noConnection': 'No connection. Check it, then try again.',
  'team.badCode': 'No workspace with that code',
  'team.removedNewCode': 'Removed. The workspace has a new join code.',
  'team.removedOldCode': 'Removed, but the join code could not be changed. They can still rejoin with it.',
  'rev.badgeEarned': 'Badge earned — {name}',
  'task.placed': 'Tasks put on the calendar: {n}',
  'task.allPlaced': 'No open tasks left to put on the calendar',
  'task.fillToday': 'Fill today’s free time',
  'goal.h.quarter': 'Quarter', 'goal.h.year': 'Year', 'goal.h.life': 'Life',
  // Inside the score ring, so one short word.
  'eff.score': 'Efficiency',
  // Badges and the monthly challenge (codes in gamify.js).
  'badge.first_block': 'First step', 'badge.first_block.hint': 'Confirm your first block',
  'badge.week_1': 'Seven straight', 'badge.week_1.hint': 'A 7-day streak',
  'badge.week_4': 'Month of momentum', 'badge.week_4.hint': 'A 30-day streak',
  'badge.blocks_50': 'Fifty kept', 'badge.blocks_50.hint': 'Confirm 50 blocks',
  'badge.blocks_250': 'Two-fifty', 'badge.blocks_250.hint': 'Confirm 250 blocks',
  'badge.tasks_100': 'Century of done', 'badge.tasks_100.hint': 'Finish 100 tasks',
  'badge.focus_25': 'Deep worker', 'badge.focus_25.hint': '25 focus sessions',
  'badge.reviewer': 'Honest witness', 'badge.reviewer.hint': 'Do 4 weekly reviews',
  'badge.planner': 'Night before', 'badge.planner.hint': 'Plan tomorrow 10 times',
  'badge.aligned': 'Becoming', 'badge.aligned.hint': 'Score 80+ efficiency in a week',
  'badge.level_5': 'Level five', 'badge.level_5.hint': 'Reach level 5',
  'chal.blocks_60': 'Keep 60 blocks', 'chal.focus_20': 'Finish 20 focus sessions',
  'chal.streak_20': 'Be active on 20 days', 'chal.tasks_80': 'Finish 80 tasks',
  'chal.goal_40h': 'Put 40 hours into your goals', 'chal.reviews_4': 'Review every week this month',

  // The search sheet. It had no t() at all, so it was English in every pack.
  'search.hint': 'Search events, routines, tasks and goals.',
  'search.none': 'Nothing matches “{q}”.',
  'search.placeholder': 'Find anything…', 'search.results': 'Search results',
  'search.task': 'Task', 'search.goal': 'Goal',
  'search.noDue': 'No due date', 'search.noTarget': 'No target date',

  // The "?" sheet of keyboard shortcuts (keys.js).
  'keys.title': 'Keyboard shortcuts', 'keys.add': 'Add something',
  'keys.search': 'Search', 'keys.today': 'Go to today',
  'keys.next': 'Next day, week or month', 'keys.prev': 'Previous day, week or month',
  'keys.help': 'Show this list',

  // Ticket thread labels: who wrote each message.
  // (Not 'sup.sent': it is defined above, and a second definition here
  // silently replaced the longer toast text.)
  'sup.fromSupport': 'Support', 'sup.fromCustomer': 'Customer',

  'sug.when': 'When should I do this?', 'sug.find': 'Find me a time',
  'sug.none': 'No open slot big enough in the next week — try a shorter estimate.',
  'sug.scheduled': 'Scheduled {d} at {t}',
  'sug.best': 'Best',
  'sug.whyDue': 'comfortably before it’s due', 'sug.whyFocus': 'inside your focus hours',
  'sug.whyDaypart': 'good time of day for this', 'sug.whyRoom': 'plenty of room around it',
  'sug.whySoon': 'soonest sensible slot', 'sug.whyMostlyFocus': 'mostly inside your focus hours',
  'sug.whyNext': 'your next real opening',

  'gsync.paused': 'Google Calendar sync paused',
  'gsync.pausedWhy': 'Google signs you out of calendar access after about an hour. Your changes are saved and will sync as soon as you reconnect.',
  'gsync.reconnect': 'Reconnect Google',
  'gsync.needsConsent': 'Cadence needs permission to use your Google Calendar.',
  'gsync.willPause': 'Google Calendar sync will stop in about an hour',
  'gsync.needsRefresh': 'Google only hands over the key that keeps sync running when you reconnect. Syncing works until then.',
  'gsync.apiDisabled': 'Turn on the Google Calendar API in Google Cloud to sync.',

  'app.guest': 'Guest — not saved',
  'guest.blocked': 'Create an account for this',
  'guest.bannerTitle': "You're browsing as a guest",
  'guest.bannerBody': 'Nothing you do in this session is saved anywhere — not on this device, not in the cloud. Close the tab and it’s gone. Create an account any time to keep it.',
  'guest.exit': 'Exit guest mode',

  'timer.focus': 'Focus', 'timer.start': 'Start', 'timer.pause': 'Pause',
  'timer.reset': 'Reset', 'timer.finished': 'Focus finished',
  'timer.resume': 'Resume', 'timer.paused': 'Paused — hold to reset',
  'timer.resumed': 'Back on',

  'msg.saved': 'Saved', 'msg.deleted': 'Deleted', 'msg.restored': 'Restored', 'common.undo': 'Undo','msg.copied': 'Copied', 'common.copy': 'Copy', 'common.you': 'you',
  'msg.queued': 'Saved on this device. It will sync when you are back online.',
  'msg.imageTooBig': 'That image is over 5 MB',
  'msg.badImage': 'Only JPEG, PNG, WebP or HEIC images',
  'msg.imageHeic': 'This device can’t open HEIC photos. Choose a JPEG or PNG instead.',
  'msg.imageOffline': 'Adding an image needs a connection. Try again when you’re back online.',
  'msg.confirmDelete': 'Delete this?', 'msg.somethingWrong': 'Something went wrong',
  'msg.confirmDeleteSeries': 'Delete this and every other time it repeats?',
  'board.failed': 'Could not load the board just now.',

  // The Review screen. It had four t() calls against two dozen strings, so
  // it stayed English whatever language the rest of the app was in.
  'rev.pointsWeek': 'Points this week', 'rev.level': 'Level', 'rev.levelN': 'Level {n}',
  'rev.challengeDone': 'Challenge complete — nice.', 'rev.challengeThis': 'This month\u2019s challenge',
  'rev.earned': 'Earned',
  'rev.reviewDone': 'Review done for this week ✓', 'rev.finishReview': 'Finish this week\u2019s review (+30)',
  'rev.board': 'This week\u2019s board', 'rev.boardLoading': 'Loading the board…',
  'rev.boardNickname': 'Pick a nickname to join the weekly board — it is the only thing other people see.',
  'rev.chooseNickname': 'Choose a nickname',
  'rev.boardEmpty': 'No scores posted yet this week — be first.',
  'rev.boardReset': 'Points reset every week, so a good week always counts.',
  'rev.selfVsIdeal': 'Current self vs ideal self', 'rev.yourRun': 'Your run',
  'rev.planned': 'Planned', 'rev.actuallyDone': 'Actually done', 'rev.planKept': 'Plan kept',
  'rev.barKept': '{n}% of plan kept', 'rev.unplanned': 'Unplanned time',
  'rev.you': '(you)', 'rev.anon': 'Anonymous',
  // Reads correctly at any number, because t() has no plural support.
  'rev.unconfirmed': '{n} not confirmed yet — tick them off on Today so this stays honest.',
  'rev.timeWent': 'Where the time went', 'rev.uncategorised': 'Uncategorised',
  // Whole sentences with slots, not fragments: word order is not universal.
  'rev.insightOver': 'You planned {t} more {cat} than you kept. Try scheduling less of it next week.',
  'rev.insightBest': '{cat} is your most reliable block — protect it.',
  'rev.timeWord': 'time', 'rev.thatCategory': 'That category',
  'rev.emptyWeek': 'Nothing scheduled this week yet.',
  'rev.emptyWeekSub': 'Plan a few blocks, then confirm them as the week goes.',
  'rev.hoursPerGoal': 'Hours invested per goal',
  'rev.goalHoursHint': 'Link a block to a goal when you create it, and its hours land here.',

  // The efficiency model in ideal.js, which renders inside Review.
  'eff.goalTime': 'Time on goals', 'eff.shape': 'Matched your ideal day',
  'eff.deep': 'Uninterrupted focus', 'eff.ontime': 'Confirmed on the day',
  'eff.accounted': 'Hours accounted for', 'eff.area': 'Area',
  // One complete sentence per branch. Handing a translator "Solid week."
  // and " The one to reclaim next week is" separately cannot produce a
  // correct sentence in a language that orders them differently.
  'eff.coachNone': 'Nothing scheduled yet — put one block in for tomorrow and you are already moving.',
  'eff.coachGreat': 'Outstanding week. You are living close to the person you described.',
  'eff.coachGreatWin': 'Outstanding week. You are living close to the person you described — {cat} especially.',
  'eff.coachSolid': 'Solid week. Keep the rhythm going.',
  'eff.coachSolidGap': 'Solid week. The one to reclaim next week is {cat} — you are at {pct}% of the hours you wanted.',
  'eff.coachProgress': 'Real progress, uneven days. Confirm your blocks as you go and this gets easier to read.',
  'eff.coachProgressGap': 'Real progress, uneven days. Protect two {cat} blocks next week and this jumps.',
  'eff.coachRough': 'Rough week — everyone has them. Pick one block for tomorrow and confirm it; that is the whole trick.',

  // The Ideal-self editor (ideal.js) and its card on Review.
  'ideal.titleNew': 'Define your ideal self', 'ideal.titleEdit': 'Your ideal self',
  'ideal.intro': 'This is the person the week gets measured against. Write it once — you can revise it any time.',
  'ideal.who': 'Who do you want to be?',
  'ideal.whoPlaceholder': 'A calm, present parent who ships real work and trains four times a week.',
  'ideal.hoursHead': 'Hours each area deserves',
  'ideal.blankHint': 'Leave an area blank if it is not part of this season of your life.',
  'ideal.perWeek': 'h / week', 'ideal.identity': 'I am someone who…',
  'ideal.part.morning': 'Morning', 'ideal.part.afternoon': 'Afternoon',
  'ideal.part.evening': 'Evening', 'ideal.part.any': 'Any time',
  'ideal.needCategory': 'Add a category first',
  'ideal.needHours': 'Give at least one area some hours',
  'ideal.saved': 'Ideal self saved',
  'rev.idealIntro': 'Describe the person you want to be and how many hours each part of your life deserves. Every week gets measured against that, not against a stranger’s idea of productive.',
  'rev.defineIdeal': 'Define my ideal self', 'rev.reviseIdeal': 'Revise my ideal self',
  // The category name sits in a slot rather than being lower-cased into
  // the sentence: lower-casing is wrong for German nouns and for names.
  'rev.idealPct': '{pct}% of the hours you wanted for {cat}',
  'rev.idealWhen': 'Preferred time: {part}',
  'rev.logged': 'Review logged — +30 points',

  // Goal ideas (onboarding.js).
  'onb.titleFirst': 'What matters to you?', 'onb.ideas': 'Goal ideas',
  'onb.pick': 'Pick a few areas — I’ll suggest goals for each.',
  'onb.skip': 'Skip for now', 'onb.show': 'Show ideas', 'onb.pickOne': 'Pick at least one',
  'onb.tapAny': 'Tap any that resonate — you can edit them later.',
  'onb.added': 'Already one of your goals',
  'onb.ready': 'You’re set — add your first block on Today',
  // The interests, and three suggested goals for each (onb.g.<area>.<0-2>).
  // A goal the user taps is saved in the language active at the time, as
  // their own text: it does not change if they switch language later.
  'onb.i.fitness': 'Fitness & health', 'onb.i.career': 'Career & work',
  'onb.i.learning': 'Learning a skill', 'onb.i.finance': 'Money & finance',
  'onb.i.relationships': 'Relationships', 'onb.i.creativity': 'Creative projects',
  'onb.i.spirituality': 'Faith & mindfulness', 'onb.i.travel': 'Travel',
  'onb.i.sideproject': 'Side project',
  'onb.g.fitness.0': 'Run a 5k without stopping',
  'onb.g.fitness.1': 'Strength train 3 times a week for 8 weeks',
  'onb.g.fitness.2': 'Walk 8,000 steps a day for a month',
  'onb.g.career.0': 'Ask your manager for feedback',
  'onb.g.career.1': 'Finish one certification this quarter',
  'onb.g.career.2': 'Update your resume or portfolio',
  'onb.g.learning.0': 'Finish one online course',
  'onb.g.learning.1': 'Read 12 books this year',
  'onb.g.learning.2': 'Practice a new language 15 minutes a day',
  'onb.g.finance.0': 'Build a 3-month emergency fund',
  'onb.g.finance.1': 'Track every expense for 30 days',
  'onb.g.finance.2': 'Pay off one debt in full',
  'onb.g.relationships.0': 'Call a friend or family member every week',
  'onb.g.relationships.1': 'Plan a date night every month',
  'onb.g.relationships.2': 'Write a letter to someone you appreciate',
  'onb.g.creativity.0': 'Finish one creative project',
  'onb.g.creativity.1': 'Write for 15 minutes every day',
  'onb.g.creativity.2': 'Share your work publicly once',
  'onb.g.spirituality.0': 'Meditate 10 minutes a day',
  'onb.g.spirituality.1': 'Reflect for 15 minutes each morning',
  'onb.g.spirituality.2': 'Keep a gratitude journal for 30 days',
  'onb.g.travel.0': 'Plan one trip this year',
  'onb.g.travel.1': 'Visit somewhere new nearby every month',
  'onb.g.travel.2': 'Save up for a specific trip',
  'onb.g.sideproject.0': 'Ship a first version in 30 days',
  'onb.g.sideproject.1': 'Talk to 10 potential users',
  'onb.g.sideproject.2': 'Set a revenue goal for the first month',
  // Suggested category names (onboarding's starter set and Settings' chips).
  // Written to the database in the language active when they are created.
  'cat.deepWork': 'Deep work', 'cat.meetings': 'Meetings', 'cat.admin': 'Admin',
  'cat.health': 'Health', 'cat.family': 'Family', 'cat.learning': 'Learning',
  'cat.errands': 'Errands', 'cat.rest': 'Rest',

  'block.goal': 'Serves which goal?', 'block.goalHint': 'Hours land in your weekly review',
  'block.protect': 'Protect this time', 'block.protectHint': 'Nothing else can be booked over it',
  'block.protected': 'Protected',
  'block.clashProtected': '{title} is protected time ({time})',
  'block.endFirst': 'The end must be after the start',
  'block.movedTo': 'Moved to {day}',
  'task.noSlotToday': 'No free slot long enough today',
  'goal.emptyBody': 'Goals turn scattered days into a direction. Start with one — or borrow an idea.',
  'goal.showIdeas': 'Show me ideas',
  'goal.milestoneHint': 'Small enough to finish in one sitting works best.',
  // Examples for the add line, in words phrase.js reads in that language:
  // a block from 6 to 7 in the morning, and a 45 minute task for tomorrow.
  // tools/test-phrase.js checks that each one really parses.
  'today.nlEg1': 'Gym 6–7am', 'today.nlEg2': 'Draft brief tomorrow 45m',
  'task.nothingOpen': 'Nothing open',
  'task.nothingOpenBody': 'Type what needs doing in the bar on Today — {ex} — and it lands here.',
  'today.nlLabel': 'Add an event or task in plain language',
  'today.nlHint': 'Try {a} or {b}',

  // Wrap up the day (wrapup.js): the evening card on Today and its sheet.
  // Counts follow a label: t() has no plurals. wrap.noDate is one of three
  // buttons side by side on a phone, so keep it to a word or two.
  'wrap.title': 'Wrap up the day', 'wrap.left': 'To sort out: {n}',
  'wrap.clear': 'Nothing left to sort out',
  'wrap.did': 'Done today', 'wrap.happened': 'Did these happen?',
  'wrap.unfinished': 'Not finished', 'wrap.noDate': 'No date',
  'wrap.noDateHint': '“No date” takes a task off your days. It stays in Tasks.',
  'wrap.restTomorrow': 'The rest to tomorrow', 'wrap.restNoDate': 'No date for the rest',
  'wrap.nextBlocks': 'Blocks: {n}, first at {time}', 'wrap.nextTasks': 'Tasks: {n} ({t})',
  'wrap.nextEmpty': 'Nothing planned yet',
  'wrap.close': 'Close the day', 'wrap.closed': 'Day closed. Rest well.',

  // Copy a day or a week (copyplan.js). copy.go is also a small button beside
  // a heading on a phone, so keep it to one word.
  'copy.go': 'Copy', 'copy.day': 'Copy this day', 'copy.week': 'Copy this week',
  'copy.what': 'What to copy', 'copy.toDays': 'To which days?', 'copy.toWeeks': 'To which weeks?',
  'copy.earlier': 'Earlier', 'copy.later': 'Later',
  'copy.pick': 'Choose where to copy to.',
  'copy.adds': 'Blocks to add: {n}', 'copy.already': 'Already there: {n}',
  'copy.refused': 'Left out because of protected time: {n}',
  'copy.overlaps': 'Overlapping another block: {n}', 'copy.noImages': 'Images are not copied.',
  'copy.routines': 'Routines repeat by themselves, so only the other blocks are copied.',
  'copy.done': 'Blocks copied: {n}', 'copy.undone': 'Copy undone',
  // Share or print a week (shareweek.js). share.go is a small button too.
  'share.go': 'Share', 'share.week': 'Share this week', 'share.print': 'Print', 'share.send': 'Send as text',
  'share.only': 'Only titles and times. Notes and images are left out.',

  // Settings (pass 13), the last screen that was English in every pack.
  'nav.main': 'Main',
  'set.focusStart': 'Focus hours start', 'set.focusEnd': 'Focus hours end',
  'set.suggestions': 'Suggestions', 'set.alertsHead': 'Reminders & alerts',
  'set.leadTime': 'Alert me before a block starts',
  'set.leadMin': '{n} min', 'set.onTime': 'On time',
  'set.tone': 'Alert tone', 'set.tonePreview': '(tap to preview)',
  'set.enableNotifs': 'Turn on notifications',
  'set.shade': 'Keep today’s tasks in the notification shade',
  // Notifications (pass 24): shown outside the app, so they were the last
  // English a user of another language still saw every day.
  // {time} is already formatted for the user's 12/24-hour choice.
  'remind.startsAt': 'Starts at {time}',
  // The shade's title. Count after a label: t() has no plurals.
  'shade.title': 'Tasks left: {n}', 'shade.empty': 'Nothing left today',
  // Alert tone names, short enough for a chip. Emoji are added by the code.
  'tone.chime': 'Chime', 'tone.ping': 'Ping', 'tone.rise': 'Rise', 'tone.soft': 'Soft',
  'tone.arcade': 'Arcade', 'tone.coin': 'Coin', 'tone.levelup': 'Level up',
  'tone.fanfare': 'Fanfare', 'tone.bloop': 'Bloop', 'tone.wobble': 'Wobble',
  'tone.marimba': 'Marimba', 'tone.drumroll': 'Drum roll', 'tone.alert': 'Alert',
  'tone.none': 'Silent',
  'set.notifsOn': 'Notifications on',
  'set.permDenied': 'Notifications are blocked — allow them in your device settings',
  'set.calShare': 'Import & share calendars',
  'set.calHint': 'Google Calendar syncs on its own in the background once connected. Outlook and Apple Calendar come in through .ics files.',
  'set.gcalSync': 'Sync Google Calendar now',
  'set.icsImport': 'Import a calendar (.ics)', 'set.icsExport': 'Export / share my calendar (.ics)',
  'set.icsDownloaded': 'Calendar file downloaded',
  'set.progressHead': 'Progress & the weekly board',
  'set.noStatement': 'No statement written yet.',
  'set.boardGuest': 'Create an account to join the weekly board — it needs somewhere to save your score.',
  'set.nickname': 'Leaderboard nickname',
  'set.nicknameHint': 'The only thing other people see. Leave it empty to stay off the board.',
  'set.showOnBoard': 'Show me on the weekly board',
  'set.nickSaved': 'Nickname saved', 'set.offBoard': 'You are off the board',
  // Counts sit after a label: t() has no plurals ("1 events").
  'ics.imported': 'Events imported: {n}',
  'ics.importedSkipped': 'Events imported: {n} · all-day events skipped: {s}',
  'ics.allDayOnly': 'Nothing imported — all-day events are not supported yet (skipped: {n})',
  'ics.nothing': 'Nothing to import',
  'ics.already': 'Already here: {n}',
  'ics.repeatsCut': 'Repeating events added for the next year: {n}',
  'ics.repeatsFirst': 'Repeating events added for the first day only: {n}',
  'gsync.grant': 'Grant calendar access to sync',
  'gsync.expired': 'Google session expired — sign in with Google again',
  'gsync.synced': 'Events synced from Google: {n}', 'gsync.upToDate': 'Already up to date',
  'gsync.allDaySkipped': 'All-day events in Google not shown here (next 30 days): {n}',
  'upd.available': 'Update available — v{v}', 'upd.download': 'Download v{v}',
  'upd.soon': 'Download link coming soon.', 'upd.openWith': 'Open with…',
  // {n} is the size of the download; MB is written the way the language does.
  'upd.now': 'Update ({n} MB)', 'upd.reload': 'Reload', 'upd.later': 'Later',
  'upd.downloading': 'Downloading {n}%', 'upd.opening': 'Opening the installer…',
  'upd.confirm': 'Android will ask you to confirm the update.', 'upd.have': 'You have v{v}.',
  'upd.check': 'Check for updates', 'upd.checking': 'Checking…', 'upd.latest': 'You have the newest version.',
  'upd.errCheck': 'Couldn’t check for updates. Check your connection and try again.',
  'upd.errNet': 'The download didn’t finish. Check your connection and try again.',
  'upd.errDamaged': 'The download was incomplete or damaged, so it was not installed. Try again in a few minutes.',
  'upd.errWrong': 'That file is not a newer Cadence, so it was not installed.',
  'upd.errInstaller': 'Android didn’t open its installer. Try again.',
  'sup.kindHelp': 'Help', 'sup.kindIdea': 'Idea', 'sup.kindBug': 'Bug',
  'sup.noSubject': '(no subject)', 'sup.answered': 'Answered',
  'sup.noneYet': 'You have not written to us yet.',
  'sup.conversation': 'Conversation', 'sup.reply': 'Write a reply',

  // The public booking page (book.html). Its visitors are strangers, not app
  // users, so the language comes from their browser rather than from prefs.
  // Counts follow a label, as elsewhere, because t() has no plurals.
  'book.title': 'Book a time',
  'book.unreachTitle': 'Couldn’t load this page',
  'book.unreachBody': 'Check your connection and try again. Nothing has been booked.',
  // {example} is a sample address, inserted as code.
  'book.noSlugTitle': 'No link specified',
  'book.noSlugBody': 'This page needs a booking link, like {example}.',
  'book.notFoundTitle': 'Link not found',
  'book.notFoundBody': 'This booking link does not exist or is no longer active.',
  'book.duration': '{n} min',
  'book.dayGroup': 'Day', 'book.timeGroup': 'Start time',
  'book.dayOpen': '{date}, open times: {n}', 'book.dayNone': '{date}, no open times',
  'book.noneThisDay': 'No open times this day. Try another.',
  'book.selected': 'Selected', 'book.when': '{date} at {time}',
  'book.name': 'Your name',
  // A placeholder name; use one that looks ordinary in the language.
  'book.namePh': 'Alex Morgan',
  'book.email': 'Email',
  'book.note': 'Anything they should know? (optional)',
  'book.confirm': 'Confirm booking', 'book.booking': 'Booking…',
  'book.needName': 'Enter your name.',
  'book.needEmail': 'Enter a valid email, like you@example.com.',
  'book.tooSoon': 'That time is now too close to book. Pick a later one.',
  'book.taken': 'Someone just booked that time. Pick another.',
  'book.netErr': 'Couldn’t reach the server. Check your connection and try again.',
  'book.genericErr': 'Something went wrong. Try again.',
  'book.booked': 'You’re booked',
  'book.join': 'Join the meeting',
  'book.saveLink': 'Save this link — you will need it at the meeting time.',
  'book.sent': 'A confirmation was sent to {email}.',
  // {app} is the word Cadence, as a link.
  'book.foot': 'Scheduling by {app}',
};

let current = 'en';
const dicts = { en: EN };

export function currentLang() { return current; }

export async function setLang(code) {
  const known = LANGS.some(l => l.code === code) ? code : 'en';
  if (!dicts[known]) {
    try { dicts[known] = (await import(`./lang/${known}.js`)).default; }
    catch (e) { console.warn('Language pack failed, staying on English', e); return current; }
  }
  current = known;
  document.documentElement.lang = known;
  document.documentElement.dir = RTL.has(known) ? 'rtl' : 'ltr';
  return current;
}

export function t(key, vars) {
  let s = dicts[current]?.[key] ?? EN[key] ?? key;
  // A function replacement, not a string: values can be user text (a search
  // query), and in a replacement string "$&" or "$'" are patterns, so typing
  // "$&" would echo the placeholder back instead of what was typed.
  if (vars) for (const k in vars) s = s.replace(new RegExp(`\\{${k}\\}`, 'g'), () => String(vars[k]));
  return s;
}

// Locale-aware day and month names, so the calendar reads natively without
// shipping a name table per language.
export function dayNames(short = true, weekStarts = 0) {
  const fmt = new Intl.DateTimeFormat(current, { weekday: short ? 'short' : 'long' });
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(2024, 8, 1 + ((i + weekStarts) % 7)); // 2024-09-01 was a Sunday
    return fmt.format(d);
  });
}

export function monthLabel(dayISO) {
  const [y, m, d] = dayISO.split('-').map(Number);
  return new Intl.DateTimeFormat(current, { month: 'long', year: 'numeric' })
    .format(new Date(y, m - 1, d));
}

// Month and year as separate strings so the header can set them at one
// size in two weights ("September" bold, "2026" regular and dimmed). The
// weight split is the one typographic move every well-set calendar shares;
// it reads as a title rather than a date stamp.
export function monthParts(dayISO) {
  const [y, m, d] = dayISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return {
    month: new Intl.DateTimeFormat(current, { month: 'long' }).format(dt),
    year: new Intl.DateTimeFormat(current, { year: 'numeric' }).format(dt)
  };
}
export function dateLabel(dayISO, opts = { weekday: 'long', month: 'short', day: 'numeric' }) {
  const [y, m, d] = dayISO.split('-').map(Number);
  return new Intl.DateTimeFormat(current, opts).format(new Date(y, m - 1, d));
}
