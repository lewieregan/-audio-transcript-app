'use client';

import { useState, useRef, useEffect, useMemo } from 'react';

interface Segment {
  start: number;
  end: number;
  text: string;
}

type ViewMode = 'timeline' | 'readable';

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [segments, setSegments] = useState<Segment[]>([]);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('readable');
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number | null>(null);
  const [filterStartTime, setFilterStartTime] = useState<string>('');
  const [filterEndTime, setFilterEndTime] = useState<string>('');
  const audioRef = useRef<HTMLAudioElement>(null);
  const segmentRefs = useRef<(HTMLDivElement | null)[]>([]);
  const paragraphRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Format time helper function
  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // Parse time string (mm:ss) to seconds
  const parseTime = (timeStr: string): number | null => {
    if (!timeStr.trim()) return null;
    const parts = timeStr.split(':');
    if (parts.length !== 2) return null;
    const mins = parseInt(parts[0], 10);
    const secs = parseInt(parts[1], 10);
    if (isNaN(mins) || isNaN(secs)) return null;
    return mins * 60 + secs;
  };

  // Filter segments based on time range
  const filteredSegments = useMemo(() => {
    if (!filterStartTime && !filterEndTime) return segments;
    
    const startSeconds = filterStartTime ? parseTime(filterStartTime) : null;
    const endSeconds = filterEndTime ? parseTime(filterEndTime) : null;

    if (startSeconds === null && endSeconds === null) return segments;

    return segments.filter((segment) => {
      const segmentStart = segment.start;
      const segmentEnd = segment.end;
      
      if (startSeconds !== null && endSeconds !== null) {
        // Both start and end specified - segment must overlap with range
        return segmentStart < endSeconds && segmentEnd > startSeconds;
      } else if (startSeconds !== null) {
        // Only start specified - segment must start after or equal to start
        return segmentStart >= startSeconds;
      } else if (endSeconds !== null) {
        // Only end specified - segment must end before or equal to end
        return segmentEnd <= endSeconds;
      }
      return true;
    });
  }, [segments, filterStartTime, filterEndTime]);

  // Process segments into readable format with paragraph-to-segment mapping
  const readableTranscriptData = useMemo(() => {
    if (filteredSegments.length === 0) return { paragraphs: [], paragraphSegments: [] };

    let currentSentence = '';
    const sentences: string[] = [];
    const sentenceToSegments: number[] = []; // Track which segment index each sentence belongs to
    let currentSegmentIndex = 0;
    const sentenceEnders = /[.!?]\s*$/;

    // Merge segments into sentences, tracking which segments belong to each sentence
    for (let segIdx = 0; segIdx < filteredSegments.length; segIdx++) {
      const segment = filteredSegments[segIdx];
      const text = segment.text.trim();
      if (!text) continue;

      currentSentence += (currentSentence ? ' ' : '') + text;

      // Check if current sentence ends with punctuation
      if (sentenceEnders.test(currentSentence)) {
        sentences.push(currentSentence.trim());
        sentenceToSegments.push(segIdx);
        currentSentence = '';
      }
    }

    // Add any remaining text as a sentence
    if (currentSentence.trim()) {
      sentences.push(currentSentence.trim());
      sentenceToSegments.push(filteredSegments.length - 1);
    }

    // Group sentences into paragraphs (2-4 sentences each)
    const paragraphs: string[] = [];
    const paragraphSegments: number[][] = []; // Track which segment indices belong to each paragraph
    let currentParagraph: string[] = [];
    let currentParagraphSegments: number[] = [];

    for (let i = 0; i < sentences.length; i++) {
      currentParagraph.push(sentences[i]);
      currentParagraphSegments.push(sentenceToSegments[i]);

      // Break into new paragraph:
      // - After 4 sentences (max)
      // - After 3 sentences (preferred)
      // - After 2 sentences if we're near the end or it's been a while
      const shouldBreak = 
        currentParagraph.length >= 4 ||
        (currentParagraph.length >= 3 && (i + 1) % 3 === 0) ||
        (currentParagraph.length >= 2 && i === sentences.length - 1);

      if (shouldBreak) {
        paragraphs.push(currentParagraph.join(' '));
        paragraphSegments.push([...currentParagraphSegments]);
        currentParagraph = [];
        currentParagraphSegments = [];
      }
    }

    // Add remaining sentences as final paragraph
    if (currentParagraph.length > 0) {
      paragraphs.push(currentParagraph.join(' '));
      paragraphSegments.push([...currentParagraphSegments]);
    }

    return { paragraphs, paragraphSegments };
  }, [filteredSegments]);

  // Check if a paragraph contains the active segment
  const isParagraphActive = (paragraphIndex: number): boolean => {
    if (activeSegmentIndex === null) return false;
    const activeSegment = segments[activeSegmentIndex];
    if (!activeSegment) return false;
    
    const paragraphSegmentIndices = readableTranscriptData.paragraphSegments[paragraphIndex];
    if (!paragraphSegmentIndices) return false;
    
    // Check if any segment in this paragraph matches the active segment
    return paragraphSegmentIndices.some((segIdx) => {
      const segment = filteredSegments[segIdx];
      return segment && 
             segment.start === activeSegment.start && 
             segment.end === activeSegment.end && 
             segment.text === activeSegment.text;
    });
  };

  // Get the start time of the first segment in a paragraph
  const getParagraphStartTime = (paragraphIndex: number): number | null => {
    const paragraphSegmentIndices = readableTranscriptData.paragraphSegments[paragraphIndex];
    if (!paragraphSegmentIndices || paragraphSegmentIndices.length === 0) return null;
    
    const firstSegmentIdx = paragraphSegmentIndices[0];
    const firstSegment = filteredSegments[firstSegmentIdx];
    return firstSegment ? firstSegment.start : null;
  };

  // Handle paragraph click to seek audio
  const handleParagraphClick = (paragraphIndex: number) => {
    const startTime = getParagraphStartTime(paragraphIndex);
    if (startTime !== null && audioRef.current) {
      audioRef.current.currentTime = startTime;
      audioRef.current.play();
    }
  };

  // Generate timeline format for copying
  const timelineTranscript = useMemo(() => {
    return filteredSegments
      .map((seg) => `${formatTime(seg.start)} - ${formatTime(seg.end)}\n${seg.text}`)
      .join('\n\n');
  }, [filteredSegments]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selectedFile = e.target.files[0];
      setFile(selectedFile);
      setError('');
      setTranscript('');
      setSegments([]);
      
      // Clean up previous audio URL
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
      
      // Create new audio URL
      const url = URL.createObjectURL(selectedFile);
      setAudioUrl(url);
    }
  };

  // Cleanup audio URL on unmount
  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  // Track active segment during audio playback
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || segments.length === 0) {
      setActiveSegmentIndex(null);
      return;
    }

    const updateActiveSegment = () => {
      const currentTime = audio.currentTime;
      // Find active segment in original segments array
      const activeIndexInOriginal = segments.findIndex(
        (seg) => currentTime >= seg.start && currentTime < seg.end
      );
      
      setActiveSegmentIndex((prevIndex) => {
        if (activeIndexInOriginal >= 0 && activeIndexInOriginal !== prevIndex) {
          // Check if this segment is in the filtered view and scroll if visible
          if (filteredSegments.length > 0) {
            const filteredIndex = filteredSegments.findIndex(
              (seg) => seg.start === segments[activeIndexInOriginal].start &&
                       seg.end === segments[activeIndexInOriginal].end &&
                       seg.text === segments[activeIndexInOriginal].text
            );
            
            if (filteredIndex >= 0) {
              // Scroll active segment into view
              setTimeout(() => {
                const segmentElement = segmentRefs.current[filteredIndex];
                if (segmentElement) {
                  segmentElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
              }, 100);
            }
          }
          
          return activeIndexInOriginal;
        } else if (activeIndexInOriginal < 0) {
          return null;
        }
        return prevIndex;
      });
    };

    audio.addEventListener('timeupdate', updateActiveSegment);
    audio.addEventListener('play', updateActiveSegment);

    return () => {
      audio.removeEventListener('timeupdate', updateActiveSegment);
      audio.removeEventListener('play', updateActiveSegment);
    };
  }, [segments, filteredSegments]);

  const handleTranscribe = async () => {
    if (!file) {
      setError('Please select a file first');
      return;
    }

    setLoading(true);
    setError('');
    setTranscript('');
    setSegments([]);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/transcribe', {
        method: 'POST',
        body: formData,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Transcription failed');
      }

      setTranscript(data.text);
      setSegments(data.segments || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transcription failed');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyReadable = async () => {
    const text = readableTranscriptData.paragraphs.join('\n\n');
    if (!text) return;

    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      setError('Failed to copy to clipboard');
    }
  };


  const handleCopyTimeline = async () => {
    if (!timelineTranscript) return;

    try {
      await navigator.clipboard.writeText(timelineTranscript);
    } catch (err) {
      setError('Failed to copy to clipboard');
    }
  };

  const handleSegmentClick = (start: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = start;
      audioRef.current.play();
    }
  };

  const handleCopySegment = async (segment: Segment, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent triggering segment click
    const segmentText = `${formatTime(segment.start)} - ${formatTime(segment.end)}\n${segment.text}`;
    try {
      await navigator.clipboard.writeText(segmentText);
    } catch (err) {
      setError('Failed to copy to clipboard');
    }
  };

  const handleCopyParagraph = async (paragraphIndex: number, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent triggering paragraph click
    const paragraph = readableTranscriptData.paragraphs[paragraphIndex];
    if (!paragraph) return;
    
    try {
      await navigator.clipboard.writeText(paragraph);
    } catch (err) {
      setError('Failed to copy to clipboard');
    }
  };

  // Scroll active paragraph into view in readable mode
  useEffect(() => {
    if (viewMode === 'readable' && activeSegmentIndex !== null) {
      const activeParagraphIndex = readableTranscriptData.paragraphSegments.findIndex((segIndices) =>
        segIndices.some((segIdx) => {
          const segment = filteredSegments[segIdx];
          const activeSegment = segments[activeSegmentIndex];
          return segment && activeSegment &&
                 segment.start === activeSegment.start && 
                 segment.end === activeSegment.end && 
                 segment.text === activeSegment.text;
        })
      );
      
      if (activeParagraphIndex >= 0) {
        setTimeout(() => {
          const paragraphElement = paragraphRefs.current[activeParagraphIndex];
          if (paragraphElement) {
            paragraphElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }, 100);
      }
    }
  }, [activeSegmentIndex, viewMode, readableTranscriptData.paragraphSegments, filteredSegments, segments]);

  return (
    <div style={{ 
      minHeight: '100vh', 
      backgroundColor: '#f5f5f5',
      padding: '20px'
    }}>
      <div style={{
        maxWidth: '900px',
        margin: '0 auto',
        backgroundColor: 'white',
        borderRadius: '8px',
        boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
        padding: '30px',
      }}>
        <h1 style={{ 
          marginBottom: '30px', 
          fontSize: '28px',
          fontWeight: '600',
          color: '#333'
        }}>
          Audio to Transcript
        </h1>

        {/* File Upload Section */}
        <div style={{ 
          marginBottom: '25px',
          padding: '20px',
          backgroundColor: '#fafafa',
          borderRadius: '6px',
          border: '1px solid #e0e0e0'
        }}>
          <input
            type="file"
            accept=".mp3,.wav,.m4a"
            onChange={handleFileChange}
            style={{ 
              marginBottom: '12px',
              fontSize: '14px'
            }}
          />
          {file && (
            <div style={{ 
              marginBottom: '12px', 
              color: '#666',
              fontSize: '14px'
            }}>
              Selected: {file.name}
            </div>
          )}
          <button
            onClick={handleTranscribe}
            disabled={loading || !file}
            style={{
              padding: '10px 24px',
              fontSize: '15px',
              fontWeight: '500',
              backgroundColor: loading || !file ? '#ccc' : '#0070f3',
              color: 'white',
              border: 'none',
              borderRadius: '5px',
              cursor: loading || !file ? 'not-allowed' : 'pointer',
              transition: 'background-color 0.2s',
            }}
          >
            {loading ? 'Transcribing...' : 'Transcribe'}
          </button>
        </div>

        {/* Error Display */}
        {error && (
          <div
            style={{
              padding: '15px',
              backgroundColor: '#fee',
              color: '#c00',
              borderRadius: '5px',
              marginBottom: '25px',
              fontSize: '14px',
            }}
          >
            {error}
          </div>
        )}

        {/* Audio Player */}
        {audioUrl && (
          <div style={{ 
            marginBottom: '30px',
            padding: '20px',
            backgroundColor: '#fafafa',
            borderRadius: '6px',
            border: '1px solid #e0e0e0'
          }}>
            <audio
              ref={audioRef}
              src={audioUrl}
              controls
              style={{ width: '100%' }}
            />
          </div>
        )}

        {/* Transcript Section */}
        {transcript && segments.length > 0 && (
          <div style={{ marginTop: '30px' }}>
            {/* Time Filter Section */}
            <div style={{
              marginBottom: '20px',
              padding: '15px',
              backgroundColor: '#f8f9fa',
              borderRadius: '6px',
              border: '1px solid #e0e0e0'
            }}>
              <div style={{
                fontSize: '14px',
                fontWeight: '500',
                marginBottom: '10px',
                color: '#333'
              }}>
                Filter by Time Range
              </div>
              <div style={{
                display: 'flex',
                gap: '12px',
                alignItems: 'center',
                flexWrap: 'wrap'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <label style={{ fontSize: '13px', color: '#666' }}>Start:</label>
                  <input
                    type="text"
                    placeholder="mm:ss (e.g., 0:30)"
                    value={filterStartTime}
                    onChange={(e) => setFilterStartTime(e.target.value)}
                    style={{
                      padding: '6px 10px',
                      fontSize: '13px',
                      border: '1px solid #ddd',
                      borderRadius: '4px',
                      width: '100px',
                      fontFamily: 'monospace'
                    }}
                  />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <label style={{ fontSize: '13px', color: '#666' }}>End:</label>
                  <input
                    type="text"
                    placeholder="mm:ss (e.g., 2:00)"
                    value={filterEndTime}
                    onChange={(e) => setFilterEndTime(e.target.value)}
                    style={{
                      padding: '6px 10px',
                      fontSize: '13px',
                      border: '1px solid #ddd',
                      borderRadius: '4px',
                      width: '100px',
                      fontFamily: 'monospace'
                    }}
                  />
                </div>
                <button
                  onClick={() => {
                    setFilterStartTime('');
                    setFilterEndTime('');
                  }}
                  style={{
                    padding: '6px 12px',
                    fontSize: '13px',
                    backgroundColor: '#666',
                    color: 'white',
                    border: 'none',
                    borderRadius: '4px',
                    cursor: 'pointer'
                  }}
                >
                  Clear Filter
                </button>
                {(filterStartTime || filterEndTime) && (
                  <div style={{
                    fontSize: '12px',
                    color: '#666',
                    fontStyle: 'italic'
                  }}>
                    Showing {filteredSegments.length} of {segments.length} segments
                  </div>
                )}
              </div>
            </div>

            {/* View Toggle and Copy Buttons */}
            <div style={{ 
              marginBottom: '20px', 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px'
            }}>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={() => setViewMode('readable')}
                  style={{
                    padding: '8px 16px',
                    fontSize: '14px',
                    fontWeight: '500',
                    backgroundColor: viewMode === 'readable' ? '#0070f3' : '#e0e0e0',
                    color: viewMode === 'readable' ? 'white' : '#333',
                    border: 'none',
                    borderRadius: '5px',
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                  }}
                >
                  Readable
                </button>
                <button
                  onClick={() => setViewMode('timeline')}
                  style={{
                    padding: '8px 16px',
                    fontSize: '14px',
                    fontWeight: '500',
                    backgroundColor: viewMode === 'timeline' ? '#0070f3' : '#e0e0e0',
                    color: viewMode === 'timeline' ? 'white' : '#333',
                    border: 'none',
                    borderRadius: '5px',
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                  }}
                >
                  Timeline
                </button>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                {viewMode === 'readable' ? (
                  <button
                    onClick={handleCopyReadable}
                    style={{
                      padding: '8px 16px',
                      fontSize: '14px',
                      backgroundColor: '#666',
                      color: 'white',
                      border: 'none',
                      borderRadius: '5px',
                      cursor: 'pointer',
                    }}
                  >
                    Copy Full Transcript
                  </button>
                ) : (
                  <button
                    onClick={handleCopyTimeline}
                    style={{
                      padding: '8px 16px',
                      fontSize: '14px',
                      backgroundColor: '#666',
                      color: 'white',
                      border: 'none',
                      borderRadius: '5px',
                      cursor: 'pointer',
                    }}
                  >
                    Copy Timeline
                  </button>
                )}
              </div>
            </div>

            {/* Transcript Content */}
            <div
              style={{
                border: '1px solid #e0e0e0',
                borderRadius: '6px',
                padding: '20px',
                maxHeight: '600px',
                overflowY: 'auto',
                backgroundColor: '#fafafa',
                lineHeight: '1.6',
              }}
            >
              {viewMode === 'readable' ? (
                <div>
                  {readableTranscriptData.paragraphs.map((paragraph, index) => {
                    const isActive = isParagraphActive(index);
                    return (
                      <div
                        key={index}
                        ref={(el) => {
                          paragraphRefs.current[index] = el;
                        }}
                        onClick={() => handleParagraphClick(index)}
                        style={{
                          fontSize: '15px',
                          color: '#333',
                          marginBottom: '16px',
                          padding: '12px',
                          borderRadius: '4px',
                          cursor: 'pointer',
                          transition: 'all 0.2s',
                          backgroundColor: isActive ? '#e3f2fd' : 'transparent',
                          borderLeft: isActive ? '3px solid #0070f3' : '3px solid transparent',
                          boxShadow: isActive ? '0 2px 4px rgba(0,112,243,0.1)' : 'none',
                          position: 'relative',
                        }}
                        onMouseEnter={(e) => {
                          if (!isActive) {
                            e.currentTarget.style.backgroundColor = '#e8f4f8';
                            e.currentTarget.style.borderLeftColor = '#0070f3';
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (!isActive) {
                            e.currentTarget.style.backgroundColor = 'transparent';
                            e.currentTarget.style.borderLeftColor = 'transparent';
                          }
                        }}
                      >
                        <button
                          onClick={(e) => handleCopyParagraph(index, e)}
                          style={{
                            position: 'absolute',
                            top: '8px',
                            right: '8px',
                            padding: '4px 10px',
                            fontSize: '11px',
                            backgroundColor: '#666',
                            color: 'white',
                            border: 'none',
                            borderRadius: '3px',
                            cursor: 'pointer',
                            opacity: 0.8,
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.opacity = '1';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.opacity = '0.8';
                          }}
                        >
                          Copy
                        </button>
                        <div style={{ paddingRight: '60px' }}>
                          {paragraph}
                        </div>
                      </div>
                    );
                  })}
                  {readableTranscriptData.paragraphs.length === 0 && (
                    <div style={{ color: '#666' }}>Processing...</div>
                  )}
                </div>
              ) : (
                <div>
                  {filteredSegments.map((segment, index) => {
                    // Find the original index for active segment tracking
                    const originalIndex = segments.findIndex(
                      (s) => s.start === segment.start && s.end === segment.end && s.text === segment.text
                    );
                    const isActive = originalIndex === activeSegmentIndex;
                    return (
                      <div
                        key={index}
                        ref={(el) => {
                          segmentRefs.current[index] = el;
                        }}
                        onClick={() => handleSegmentClick(segment.start)}
                        style={{
                          padding: '12px',
                          marginBottom: '10px',
                          cursor: 'pointer',
                          borderRadius: '4px',
                          transition: 'all 0.2s',
                          backgroundColor: isActive ? '#e3f2fd' : 'transparent',
                          borderLeft: `3px solid ${isActive ? '#0070f3' : 'transparent'}`,
                          boxShadow: isActive ? '0 2px 4px rgba(0,112,243,0.1)' : 'none',
                        }}
                        onMouseEnter={(e) => {
                          if (!isActive) {
                            e.currentTarget.style.backgroundColor = '#e8f4f8';
                            e.currentTarget.style.borderLeftColor = '#0070f3';
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (!isActive) {
                            e.currentTarget.style.backgroundColor = 'transparent';
                            e.currentTarget.style.borderLeftColor = 'transparent';
                          }
                        }}
                      >
                        <div style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          marginBottom: '6px',
                        }}>
                          <div
                            style={{
                              fontSize: '12px',
                              color: isActive ? '#0070f3' : '#666',
                              fontWeight: '500',
                              fontFamily: 'monospace',
                            }}
                          >
                            {formatTime(segment.start)} - {formatTime(segment.end)}
                          </div>
                          <button
                            onClick={(e) => handleCopySegment(segment, e)}
                            style={{
                              padding: '4px 10px',
                              fontSize: '11px',
                              backgroundColor: '#666',
                              color: 'white',
                              border: 'none',
                              borderRadius: '3px',
                              cursor: 'pointer',
                              opacity: 0.8,
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.opacity = '1';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.opacity = '0.8';
                            }}
                          >
                            Copy
                          </button>
                        </div>
                        <div style={{ 
                          fontSize: '14px', 
                          lineHeight: '1.5',
                          color: isActive ? '#0070f3' : '#333',
                          fontWeight: isActive ? '500' : 'normal',
                        }}>
                          {segment.text}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
