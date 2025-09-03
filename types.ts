
export interface Question {
  id: number;
  question: string;
  options: string[];
  answer: string;
  category: string;
}

export enum AppStatus {
  Ready,
  TopicSelection,
  Active,
  Finished,
  CheckpointResult,
}

export enum GameMode {
  Classic = 'Classic',
  Checkpoint = 'Checkpoint',
  Practice = 'Practice',
  Topic = 'Topic',
}

export interface UserProfile {
  totalAttempted: number;
  totalCorrect: number;
  wrongQuestionIds: number[];
  achievements: string[];
  lastPlayed: number | null; // epoch time
}