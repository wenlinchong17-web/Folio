/**
 * 领域包的对外入口。
 * 服务和界面只从包名引入，不直接引用内部文件，以后移动文件时外面的导入不用跟着改。
 */

export { accountIssues, normalizeAccount, phoneIssue } from "./account.js"
export type { AccountDraft, AccountIssue } from "./account.js"
export { answerText } from "./answerText.js"
export { GRADES_BY_STAGE, GROUP_TITLES, SUBJECTS_BY_STAGE, gradesForStage, isDifficulty, isQuestionType, isStage, subjectsForStage } from "./catalog.js"
export { ISSUE_MESSAGES, issue } from "./issues.js"
export type { FieldIssue, IssueCode } from "./issues.js"
export { isSamePaperScope, layoutPaper } from "./layout.js"
export { splitPaper } from "./paper.js"
export type { NumberedPaperItem, PaperSides } from "./paper.js"
export type { LayoutQuestion, LayoutSection, PaperLayout } from "./layout.js"
export { parseImport, splitImportBlocks } from "./parseImport.js"
export type { ImportBlock, QuestionBlock, UnrecognizedBlock } from "./parseImport.js"
export { plainStemPreview } from "./preview.js"
export { completeQuestion, normalizeQuestion } from "./question.js"
export { DEFAULT_SCORES, defaultScore, isValidScore, scoreFromHalfUnits, scoreToHalfUnits, sumScores } from "./score.js"
export { countBlanks } from "./text.js"
export { DIFFICULTIES, GROUPINGS, QUESTION_TYPES, SPACINGS, STAGES } from "./types.js"
export type { Answer, Difficulty, Grouping, Option, QuestionDraft, QuestionInput, QuestionType, Spacing, Stage } from "./types.js"
export { validateQuestion } from "./validate.js"
