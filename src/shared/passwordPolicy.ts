export interface PasswordRuleCheck {
  id: string;
  label: string;
  passed: boolean;
}

export interface PasswordContext {
  email?: string;
  fullName?: string;
  phone?: string;
}

export interface PasswordEvaluation {
  isValid: boolean;
  strength: 'weak' | 'fair' | 'strong';
  score: number; // 0 - 100
  errorMessage: string | null;
  checks: PasswordRuleCheck[];
}

const WEAK_WORDS = [
  'password',
  'passw',
  'admin',
  'welcome',
  'qwerty',
  'letmein',
  'cashapp',
  'money',
  'dollar',
  'bitcoin',
  'login',
  'account',
  'client',
  'secret',
  'master',
  'dragon',
  'iloveyou',
  'changeme',
  'football',
  'monkey',
  'baseball',
  'sunshine',
  'princess',
  'default',
  'support',
  'verify',
  'system',
  'testing',
  'summer',
  'winter',
  'spring',
  'autumn',
];

const SEQUENTIAL_RUNS = [
  '012', '123', '234', '345', '456', '567', '678', '789',
  '987', '876', '765', '654', '543', '432', '321', '210',
  'abc', 'bcd', 'cde', 'def', 'efg', 'fgh', 'ghi', 'hij',
  'ijk', 'jkl', 'klm', 'lmn', 'mno', 'nop', 'opq', 'pqr',
  'qrs', 'rst', 'stu', 'tuv', 'uvw', 'vwx', 'wxy', 'xyz',
  'zyx', 'yxw', 'xwv', 'cba',
  'qwe', 'wer', 'ert', 'rty', 'tyu', 'yui', 'uio', 'iop',
  'asd', 'sdf', 'dfg', 'fgh', 'ghj', 'hjk', 'jkl',
  'zxc', 'xcv', 'cvb', 'vbn', 'bnm',
  'qaz', 'wsx', 'edc',
];

function normalizeLeetspeak(input: string): string {
  return input
    .toLowerCase()
    .replace(/@/g, 'a')
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[$5]/g, 's')
    .replace(/7/g, 't')
    .replace(/4/g, 'a');
}

function hasWeakPersonalOverlap(password: string, context?: PasswordContext): boolean {
  if (!context) return false;
  const lower = password.toLowerCase();

  if (context.email) {
    const localPart = context.email.trim().toLowerCase().split('@')[0] || '';
    if (localPart.length >= 3 && lower.includes(localPart)) {
      return true;
    }
  }

  if (context.fullName) {
    const tokens = context.fullName
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    for (const token of tokens) {
      if (lower.includes(token)) {
        return true;
      }
    }
  }

  if (context.phone) {
    const digits = context.phone.replace(/\D/g, '');
    if (digits.length >= 4) {
      for (let i = 0; i <= digits.length - 4; i++) {
        if (lower.includes(digits.slice(i, i + 4))) {
          return true;
        }
      }
    }
  }

  return false;
}

export function evaluatePasswordStrength(
  password: string,
  context?: PasswordContext
): PasswordEvaluation {
  const hasMinLength = password.length >= 8;
  const hasMaxLength = password.length <= 128;
  const hasNoSpaces = !/\s/.test(password);
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);

  const lower = password.toLowerCase();
  const leet = normalizeLeetspeak(password);
  const uniqueChars = new Set(password).size;
  const hasRepeatedRun = /(.)\1\1/.test(password);
  const hasSequentialRun = SEQUENTIAL_RUNS.some((seq) => lower.includes(seq));
  const hasCommonWord = WEAK_WORDS.some((w) => lower.includes(w) || leet.includes(w));
  const hasPersonalData = hasWeakPersonalOverlap(password, context);
  const isPredictableShape =
    /^[A-Z][a-z]{2,}[0-9]{1,3}[^A-Za-z0-9\s]{1,2}$/.test(password) ||
    /^[A-Z]{2,}[0-9]{2,}[^A-Za-z0-9\s]+$/.test(password);
  const hasEnoughVariety = uniqueChars >= 6;

  const noWeakPatterns =
    password.length > 0 &&
    hasNoSpaces &&
    hasEnoughVariety &&
    !hasRepeatedRun &&
    !hasSequentialRun &&
    !hasCommonWord &&
    !hasPersonalData &&
    !isPredictableShape;

  const checks: PasswordRuleCheck[] = [
    { id: 'length', label: 'At least 8 characters', passed: hasMinLength && hasMaxLength },
    { id: 'upper', label: 'At least 1 uppercase letter (A-Z)', passed: hasUppercase },
    { id: 'lower', label: 'At least 1 lowercase letter (a-z)', passed: hasLowercase },
    { id: 'digit', label: 'At least 1 number / digit (0-9)', passed: hasDigit },
    { id: 'special', label: 'At least 1 special character (!@#$%^&*)', passed: hasSpecial },
    {
      id: 'entropy',
      label: 'No weak words, spaces, repeats, or sequences',
      passed: noWeakPatterns,
    },
  ];

  // Calculate sensitive score
  let score = 0;
  if (hasMinLength) score += 20;
  if (password.length >= 10) score += 10;
  if (hasUppercase) score += 15;
  if (hasLowercase) score += 15;
  if (hasDigit) score += 15;
  if (hasSpecial) score += 15;
  if (noWeakPatterns) score += 10;

  if (!hasNoSpaces || hasRepeatedRun || hasSequentialRun || hasCommonWord || hasPersonalData) {
    score = Math.min(score, 35);
  }
  if (isPredictableShape || !hasEnoughVariety) {
    score = Math.min(score, 45);
  }
  if (password.length === 0) {
    score = 0;
  }

  let errorMessage: string | null = null;
  if (!hasMinLength) {
    errorMessage = 'Your password is weak. It must be at least 8 characters long.';
  } else if (!hasMaxLength) {
    errorMessage = 'Password cannot exceed 128 characters.';
  } else if (!hasNoSpaces) {
    errorMessage = 'Your password is weak. Spaces are not allowed in passwords.';
  } else if (!hasUppercase) {
    errorMessage = 'Your password is weak. Include at least one uppercase letter (A-Z).';
  } else if (!hasLowercase) {
    errorMessage = 'Your password is weak. Include at least one lowercase letter (a-z).';
  } else if (!hasDigit) {
    errorMessage = 'Your password is weak. Include at least one digit (0-9).';
  } else if (!hasSpecial) {
    errorMessage = 'Your password is weak. Include at least one special character (e.g. !@#$%^&*).';
  } else if (hasCommonWord) {
    errorMessage = 'Your password is weak. Avoid common words or predictable phrases.';
  } else if (hasPersonalData) {
    errorMessage = 'Your password is weak. Do not include your name, email, or phone digits.';
  } else if (hasRepeatedRun) {
    errorMessage = 'Your password is weak. Avoid repeating the same character multiple times in a row.';
  } else if (hasSequentialRun) {
    errorMessage = 'Your password is weak. Avoid sequential patterns like 123, abc, or qwerty.';
  } else if (!hasEnoughVariety) {
    errorMessage = 'Your password is weak. Use at least 6 different characters for stronger protection.';
  } else if (isPredictableShape) {
    errorMessage =
      'Your password is weak. Mix uppercase, lowercase, digits, and special characters in an unpredictable order.';
  }

  const isValid = errorMessage === null;
  const strength: 'weak' | 'fair' | 'strong' = isValid
    ? 'strong'
    : score >= 55
      ? 'fair'
      : 'weak';

  return {
    isValid,
    strength,
    score,
    errorMessage,
    checks,
  };
}

const UPPER_POOL = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER_POOL = 'abcdefghijkmnopqrstuvwxyz';
const DIGIT_POOL = '23456789';
const SPECIAL_POOL = '!@#$%^&*?';
const ALL_POOL = `${UPPER_POOL}${LOWER_POOL}${DIGIT_POOL}${SPECIAL_POOL}`;

function randomIndex(max: number): number {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return arr[0] % max;
  }
  return Math.floor(Math.random() * max);
}

function pickChar(pool: string): string {
  return pool[randomIndex(pool.length)];
}

export function generateStrongPassword(context?: PasswordContext, length = 14): string {
  const targetLen = Math.max(12, Math.min(24, length));

  for (let attempt = 0; attempt < 25; attempt++) {
    const chars: string[] = [
      pickChar(UPPER_POOL),
      pickChar(UPPER_POOL),
      pickChar(LOWER_POOL),
      pickChar(LOWER_POOL),
      pickChar(DIGIT_POOL),
      pickChar(DIGIT_POOL),
      pickChar(SPECIAL_POOL),
      pickChar(SPECIAL_POOL),
    ];

    while (chars.length < targetLen) {
      chars.push(pickChar(ALL_POOL));
    }

    // Fisher-Yates shuffle
    for (let i = chars.length - 1; i > 0; i--) {
      const j = randomIndex(i + 1);
      const tmp = chars[i];
      chars[i] = chars[j];
      chars[j] = tmp;
    }

    const candidate = chars.join('');
    const evaluated = evaluatePasswordStrength(candidate, context);
    if (evaluated.isValid) {
      return candidate;
    }
  }

  return 'K9!mV#x7Qp@4Lz';
}

