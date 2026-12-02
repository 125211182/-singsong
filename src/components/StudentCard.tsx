'use client';

import type { StudentScoreData } from '@/lib/audio-analysis';

interface StudentCardProps {
  score: StudentScoreData;
  audioSrc?: string;
}

export default function StudentCard({ score, audioSrc }: StudentCardProps) {
  const playbackUrl = audioSrc || score.audioUrl;

  return (
    <div className="student-card" style={{ borderLeftColor: score.rankColor }}>
      <div className="card-top">
        <div className="stu-name">
          {score.name}{' '}
          <span className="rank-badge" style={{ background: score.rankColor }}>
            {score.rank}
          </span>
          {score.rankTitle && (
            <span className="rank-title" style={{ color: score.rankColor }}>
              {score.rankTitle}
            </span>
          )}
        </div>
        <div className="stu-total" style={{ color: score.rankColor }}>
          {score.total}
        </div>
      </div>

      <div className="dim-bars">
        <div className="dim-row">
          <span className="dim-label">音准</span>
          <div className="dim-track">
            <div className="dim-fill" style={{ width: `${score.pitch}%`, background: '#30d158' }} />
          </div>
          <span className="dim-score">{score.pitch}</span>
        </div>
        <div className="dim-row">
          <span className="dim-label">节奏</span>
          <div className="dim-track">
            <div className="dim-fill" style={{ width: `${score.rhythm}%`, background: '#0a84ff' }} />
          </div>
          <span className="dim-score">{score.rhythm}</span>
        </div>
        <div className="dim-row">
          <span className="dim-label">情绪</span>
          <div className="dim-track">
            <div className="dim-fill" style={{ width: `${score.emotion}%`, background: '#ffd60a' }} />
          </div>
          <span className="dim-score">{score.emotion}</span>
        </div>
      </div>

      <div className="pro-comment">
        {score.comments.overall && (
          <div className="comment-item">
            <span className="c-label">🏆 总评:</span>
            <span>{score.comments.overall}</span>
          </div>
        )}
        <div className="comment-item">
          <span className="c-label">🎵 音准:</span>
          <span>{score.comments.pitch}</span>
        </div>
        <div className="comment-item">
          <span className="c-label">🥁 节奏:</span>
          <span>{score.comments.rhythm}</span>
        </div>
        <div className="comment-item">
          <span className="c-label">❤️ 情绪:</span>
          <span>{score.comments.emotion}</span>
        </div>
      </div>

      {score.phraseScores && score.phraseScores.length > 0 && (
        <div className="phrase-details mt-3">
          <div className="phrase-details-header">
            <span>📊 歌曲得分明细</span>
            <span style={{ marginLeft: 'auto', fontSize: '11px', fontWeight: 'normal' }}>
              共 {score.phraseScores.length} 个片段
            </span>
          </div>
          <div className="phrase-details-content">
            {score.phraseScores.map((phrase) => (
              <div key={phrase.id} className="phrase-item">
                <div className="phrase-time-badge">
                  {phrase.startTime.toFixed(1)}s-{phrase.endTime.toFixed(1)}s
                </div>
                <div className="phrase-info">
                  <div className="phrase-scores">
                    <div className="phrase-score-item">
                      <span className="phrase-label">🎵 音准</span>
                      <span
                        className={
                          phrase.pitch >= 90
                            ? 'phrase-score-high'
                            : phrase.pitch >= 80
                              ? 'phrase-score-good'
                              : 'phrase-score-low'
                        }
                      >
                        {Math.round(phrase.pitch)}
                      </span>
                    </div>
                    <div className="phrase-score-item">
                      <span className="phrase-label">🥁 节奏</span>
                      <span
                        className={
                          phrase.rhythm >= 90
                            ? 'phrase-score-high'
                            : phrase.rhythm >= 80
                              ? 'phrase-score-good'
                              : 'phrase-score-low'
                        }
                      >
                        {Math.round(phrase.rhythm)}
                      </span>
                    </div>
                    <div className="phrase-score-item">
                      <span className="phrase-label">❤️ 情绪</span>
                      <span
                        className={
                          phrase.emotion >= 90
                            ? 'phrase-score-high'
                            : phrase.emotion >= 80
                              ? 'phrase-score-good'
                              : 'phrase-score-low'
                        }
                      >
                        {Math.round(phrase.emotion)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {playbackUrl && <audio controls src={playbackUrl} />}
    </div>
  );
}
