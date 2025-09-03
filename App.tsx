import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { GoogleGenAI } from "@google/genai";
import { AppStatus, GameMode, Question, UserProfile } from './types';
import { ALL_QUESTIONS } from './constants';
import useLocalStorage from './hooks/useLocalStorage';
import StartScreen from './components/StartScreen';
import Quiz from './components/Quiz';
import Results from './components/Results';
import TopicSelectionScreen from './components/TopicSelectionScreen';

const CLASSIC_QUIZ_LENGTH = 40;
const CHECKPOINT_LENGTH = 20;
const CHECKPOINT_MISTAKE_LIMIT = 3;
const HINTS_PER_QUIZ = 3;

interface QuizState {
  appStatus: AppStatus;
  gameMode: GameMode | null;
  questions: Question[];
  currentQuestionIndex: number;
  userAnswers: string[];
  checkpointMistakes: number;
  selectedTopic: string | null;
}

const initialQuizState: QuizState = {
  appStatus: AppStatus.Ready,
  gameMode: null,
  questions: [],
  currentQuestionIndex: 0,
  userAnswers: [],
  checkpointMistakes: 0,
  selectedTopic: null,
};

const App: React.FC = () => {
  const [quizState, setQuizState] = useLocalStorage<QuizState>('ceeQuizState', initialQuizState);
  const { appStatus, gameMode, questions, currentQuestionIndex, userAnswers, checkpointMistakes, selectedTopic } = quizState;

  const [userProfile, setUserProfile] = useLocalStorage<UserProfile>('ceeQuizProfile', {
    totalAttempted: 0,
    totalCorrect: 0,
    wrongQuestionIds: [],
    achievements: [],
    lastPlayed: null,
  });

  const [hint, setHint] = useState<string | null>(null);
  const [isHintLoading, setIsHintLoading] = useState(false);
  const [hintsLeft, setHintsLeft] = useState(HINTS_PER_QUIZ);

  useEffect(() => {
    // On initial load, check if we are resuming a checkpoint quiz.
    // If so, reset the user to the beginning of their current checkpoint.
    if (quizState.gameMode === GameMode.Checkpoint && quizState.appStatus === AppStatus.Active && quizState.currentQuestionIndex > 0) {
        const checkpointStartIndex = Math.floor(quizState.currentQuestionIndex / CHECKPOINT_LENGTH) * CHECKPOINT_LENGTH;
        // Only reset if they are not already at the start of a checkpoint
        if (quizState.currentQuestionIndex !== checkpointStartIndex) {
            setQuizState(prev => ({
                ...prev,
                currentQuestionIndex: checkpointStartIndex,
                userAnswers: [], // Reset answers for the checkpoint
                checkpointMistakes: 0, // Reset mistakes for the checkpoint
            }));
        }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Empty array ensures this runs only once on mount

  const currentQuizQuestions = useMemo(() => {
    if (gameMode === GameMode.Checkpoint) {
      const topicQuestions = ALL_QUESTIONS.filter(q => q.category === selectedTopic);
      const checkpointIndex = Math.floor(currentQuestionIndex / CHECKPOINT_LENGTH);
      const startIndex = checkpointIndex * CHECKPOINT_LENGTH;
      return topicQuestions.slice(startIndex, startIndex + CHECKPOINT_LENGTH);
    }
    return questions;
  }, [gameMode, questions, currentQuestionIndex, selectedTopic]);

  const score = useMemo(() => {
    return userAnswers.reduce((acc, answer, index) => {
      if (currentQuizQuestions[index] && answer === currentQuizQuestions[index].answer) {
        return acc + 1;
      }
      return acc;
    }, 0);
  }, [userAnswers, currentQuizQuestions]);

  const setLastPlayed = useCallback(() => {
    setUserProfile(prev => ({
        ...prev,
        lastPlayed: new Date().getTime(),
    }));
  }, [setUserProfile]);

  const checkAchievements = useCallback((finalScore: number, totalQuestions: number) => {
    const newAchievements = new Set(userProfile.achievements);
    if (finalScore === totalQuestions && totalQuestions > 0) {
        newAchievements.add("Perfect Score!");
    }
    if (gameMode === GameMode.Practice && finalScore === totalQuestions && totalQuestions > 0) {
        newAchievements.add("Comeback Kid");
    }
    setUserProfile(prev => ({...prev, achievements: Array.from(newAchievements)}));
  }, [userProfile.achievements, gameMode, setUserProfile]);
  
  const handleSelectMode = useCallback((mode: GameMode) => {
    setQuizState({
      ...initialQuizState,
      appStatus: AppStatus.TopicSelection,
      gameMode: mode,
    });
    setHintsLeft(HINTS_PER_QUIZ);
  }, [setQuizState]);

  const handleRestart = useCallback(() => {
    setQuizState(initialQuizState);
  }, [setQuizState]);

  const handleTopicSelected = useCallback((topic: string) => {
    const allTopicQuestions = ALL_QUESTIONS.filter(q => q.category === topic);
    let newQuestions: Question[] = [];

    switch (gameMode) {
      case GameMode.Classic:
        const shuffledClassic = [...allTopicQuestions].sort(() => 0.5 - Math.random());
        newQuestions = shuffledClassic.slice(0, Math.min(shuffledClassic.length, CLASSIC_QUIZ_LENGTH));
        break;
      case GameMode.Checkpoint:
        newQuestions = allTopicQuestions; // Keep original order for progression
        break;
      case GameMode.Topic:
        newQuestions = [...allTopicQuestions].sort(() => 0.5 - Math.random());
        break;
      case GameMode.Practice:
        const wrongIds = new Set(userProfile.wrongQuestionIds);
        const practiceQs = allTopicQuestions.filter(q => wrongIds.has(q.id));
        newQuestions = practiceQs.sort(() => 0.5 - Math.random());
        break;
      default:
        newQuestions = [];
    }
    
    if (newQuestions.length === 0) {
      handleRestart(); // Fallback to main menu if no questions are found
      return;
    }

    setQuizState(prev => ({
      ...prev,
      appStatus: AppStatus.Active,
      questions: newQuestions,
      selectedTopic: topic,
      currentQuestionIndex: 0,
      userAnswers: [],
      checkpointMistakes: 0,
    }));
    setHintsLeft(HINTS_PER_QUIZ);
  }, [setQuizState, gameMode, userProfile.wrongQuestionIds, handleRestart]);

  const handleAnswerSelect = useCallback((answer: string) => {
    const currentQuestion = questions[currentQuestionIndex];
    if (!currentQuestion) return; // Safeguard if questions are not loaded
    const currentQuestionId = currentQuestion.id;
    const isCorrect = answer !== "Time's up!" && currentQuestion.answer === answer;

    setUserProfile(prev => {
        const newWrongIds = new Set(prev.wrongQuestionIds);

        if (isCorrect) {
            // If correct in Practice Mode, remove the question from weaknesses
            if (gameMode === GameMode.Practice) {
                newWrongIds.delete(currentQuestionId);
            }
        } else {
            // If incorrect, add the question to weaknesses
            newWrongIds.add(currentQuestionId);
        }

        return {
            ...prev,
            totalAttempted: prev.totalAttempted + 1,
            totalCorrect: prev.totalCorrect + (isCorrect ? 1 : 0),
            wrongQuestionIds: Array.from(newWrongIds),
        };
    });

    setQuizState(prev => {
      const newAnswers = [...prev.userAnswers, answer];
      const newMistakes = prev.checkpointMistakes + (isCorrect ? 0 : 1);
      const nextIndex = prev.currentQuestionIndex + 1;
      
      if (prev.gameMode === GameMode.Checkpoint) {
        if (newMistakes >= CHECKPOINT_MISTAKE_LIMIT || (nextIndex % CHECKPOINT_LENGTH === 0 && nextIndex > 0)) {
            const finalAnswers = [...prev.userAnswers, answer];
            return { ...prev, userAnswers: finalAnswers, checkpointMistakes: newMistakes, appStatus: AppStatus.CheckpointResult };
        }
      }

      if (nextIndex < prev.questions.length) {
          setHint(null);
          return { ...prev, userAnswers: newAnswers, currentQuestionIndex: nextIndex, checkpointMistakes: newMistakes };
      } else {
          const checkpointAwareQuestions = prev.gameMode === GameMode.Checkpoint ?
            ALL_QUESTIONS.filter(q => q.category === prev.selectedTopic) :
            prev.questions;

          const finalScore = newAnswers.reduce((acc, ans, index) => {
              const questionIndex = prev.gameMode === GameMode.Checkpoint ? 
                (Math.floor(prev.currentQuestionIndex / CHECKPOINT_LENGTH) * CHECKPOINT_LENGTH) + index :
                index;

              if (checkpointAwareQuestions[questionIndex] && ans === checkpointAwareQuestions[questionIndex].answer) {
                return acc + 1;
              }
              return acc;
            }, 0);
          checkAchievements(finalScore, newAnswers.length);
          setLastPlayed();
          return { ...prev, userAnswers: newAnswers, appStatus: AppStatus.Finished };
      }
    });

  }, [questions, currentQuestionIndex, gameMode, setUserProfile, setQuizState, checkAchievements, setLastPlayed]);


  const handleTimeout = useCallback(() => {
    handleAnswerSelect("Time's up!");
  }, [handleAnswerSelect]);

  
  const handleNextCheckpoint = useCallback(() => {
    setQuizState(prev => ({
        ...prev,
        currentQuestionIndex: prev.currentQuestionIndex + 1,
        userAnswers: [],
        checkpointMistakes: 0,
        appStatus: AppStatus.Active
    }));
    setHintsLeft(HINTS_PER_QUIZ);
  }, [setQuizState]);

  const handleRetryCheckpoint = useCallback(() => {
    const checkpointIndex = Math.floor(currentQuestionIndex / CHECKPOINT_LENGTH);
    setQuizState(prev => ({
        ...prev,
        currentQuestionIndex: checkpointIndex * CHECKPOINT_LENGTH,
        userAnswers: [],
        checkpointMistakes: 0,
        appStatus: AppStatus.Active
    }));
    setHintsLeft(HINTS_PER_QUIZ);
  }, [currentQuestionIndex, setQuizState]);

  const handleGetHint = useCallback(async () => {
    if (hintsLeft <= 0 || isHintLoading) return;
    if (!process.env.API_KEY) {
        setHint("API Key not configured. Cannot fetch hint.");
        return;
    }
    
    setHintsLeft(prev => prev - 1);
    setIsHintLoading(true);
    setHint(null);
    try {
        const currentQuestion = questions[currentQuestionIndex];
        const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
        const prompt = `Give a short, subtle, one-sentence hint for this multiple-choice ${currentQuestion.category} question. Do not state the answer or reveal key parts of the answer. Focus on the underlying concept. Question: "${currentQuestion.question}". Options: ${currentQuestion.options.join(', ')}. The correct answer is "${currentQuestion.answer}".`;
        
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: prompt,
        });

        setHint(response.text);
    } catch (error) {
        console.error("Error fetching hint:", error);
        setHint("Sorry, couldn't get a hint right now.");
    } finally {
        setIsHintLoading(false);
    }
}, [questions, currentQuestionIndex, hintsLeft, isHintLoading]);

  const renderContent = () => {
    switch (appStatus) {
      case AppStatus.Active:
        const questionForQuiz = questions[currentQuestionIndex];
        if (!questionForQuiz) {
            handleRestart();
            return <StartScreen onSelectMode={handleSelectMode} profile={userProfile} />;
        }
        let questionNumber: number;
        let totalQuestions: number;

        if (gameMode === GameMode.Checkpoint) {
          questionNumber = (currentQuestionIndex % CHECKPOINT_LENGTH) + 1;
          totalQuestions = CHECKPOINT_LENGTH;
        } else {
          questionNumber = currentQuestionIndex + 1;
          totalQuestions = questions.length;
        }

        return (
          <Quiz 
            question={questionForQuiz}
            onAnswerSelect={handleAnswerSelect}
            onTimeout={handleTimeout}
            questionNumber={questionNumber}
            totalQuestions={totalQuestions}
            mistakesLeft={gameMode === GameMode.Checkpoint ? CHECKPOINT_MISTAKE_LIMIT - checkpointMistakes : undefined}
            onGetHint={handleGetHint}
            hint={hint}
            isHintLoading={isHintLoading}
            hintsLeft={hintsLeft}
            gameMode={gameMode!}
            onRestart={handleRestart}
          />
        );
      case AppStatus.TopicSelection:
        return <TopicSelectionScreen onSelectTopic={handleTopicSelected} onBack={handleRestart} gameMode={gameMode!} profile={userProfile} />;
      case AppStatus.CheckpointResult:
      case AppStatus.Finished:
        return (
          <Results 
            score={score}
            onRestart={handleRestart}
            questions={currentQuizQuestions}
            userAnswers={userAnswers}
            gameMode={gameMode!}
            status={appStatus}
            onNextCheckpoint={handleNextCheckpoint}
            onRetryCheckpoint={handleRetryCheckpoint}
            checkpointMistakes={checkpointMistakes}
          />
        );
      case AppStatus.Ready:
      default:
        return <StartScreen onSelectMode={handleSelectMode} profile={userProfile} />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-4 font-sans">
      <div className="w-full max-w-3xl mx-auto">
        <header className="mb-8 text-center">
          <h1 className="text-4xl md:text-5xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-sky-400 to-emerald-400">
            CEE Challenge Quiz
          </h1>
          <p className="text-slate-400 mt-2">Your ultimate preparation tool for the Common Entrance Examination.</p>
        </header>
        <main className="bg-slate-800 rounded-2xl shadow-2xl p-6 md:p-8 min-h-[400px] flex flex-col justify-center transition-all duration-300">
          {renderContent()}
        </main>
      </div>
    </div>
  );
};

export default App;
