import { useEffect, useState, useCallback, useRef, useMemo } from 'react';


// Types
export interface ChatMessage {
  id: string;
  roomId: string;
  username: string;
  message: string;
  messageType: 'text' | 'system' | 'file';
  createdAt: string;
  userId?: string;
}

export interface ChatParticipant {
  id: string;
  roomId: string;
  username: string;
  joinedAt: string;
  lastSeen: string;
  isOnline: boolean;
  userId?: string;
}

export interface ChatRoom {
  id: string;
  roomId: string;
  name: string;
  password: string;
  expiryTime: string;
  expiresAt: string;
  isActive: boolean;
}

export interface ChatError {
  code: string;
  message: string;
  timestamp: Date;
}

export interface ChatState {
  messages: ChatMessage[];
  participants: ChatParticipant[];
  isConnected: boolean;
  isLoading: boolean;
  error: ChatError | null;
  lastMessageId: string | null;
}

export interface ChatActions {
  userId: string;
  sendMessage: (message: string, username: string, messageType?: 'text' | 'system' | 'file') => Promise<ChatMessage>;
  joinRoom: (username: string) => Promise<ChatParticipant>;
  updateParticipantStatus: (username: string, isOnline: boolean) => Promise<ChatParticipant>;
  kickParticipant: (targetUsername: string, adminUsername: string, adminUserId: string) => Promise<void>;
  fetchMessages: (limit?: number) => Promise<void>;
  fetchParticipants: () => Promise<void>;
  reconnect: () => Promise<void>;
  clearError: () => void;
}

// Constants
const RETRY_ATTEMPTS = 3;
const RETRY_DELAY = 1000;
const MESSAGE_LIMIT = 100;
const POLL_INTERVAL_MS = 2000;
const DEBOUNCE_DELAY = 300;

// Utility functions
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const debounce = <T extends (...args: any[]) => any>(
  func: T,
  delay: number
): ((...args: Parameters<T>) => void) => {
  let timeoutId: NodeJS.Timeout;
  return (...args: Parameters<T>) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => func(...args), delay);
  };
};

const createError = (code: string, message: string): ChatError => ({
  code,
  message,
  timestamp: new Date()
});

// API client with retry logic
class ChatAPIClient {
  private static async makeRequest<T>(url: string, options: RequestInit = {}, retryCount = 0): Promise<T> {
    try {
      const response = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          ...options.headers,
        },
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();

      if (!data.success) {
        throw new Error(data.error || 'API request failed');
      }

      return data;
    } catch (error) {
      if (retryCount < RETRY_ATTEMPTS) {
        console.warn(`API request failed, retrying... (${retryCount + 1}/${RETRY_ATTEMPTS})`);
        await sleep(RETRY_DELAY * (retryCount + 1));
        return this.makeRequest<T>(url, options, retryCount + 1);
      }
      throw error;
    }
  }

  static async fetchMessages(roomId: string, limit = MESSAGE_LIMIT): Promise<{ messages: ChatMessage[] }> {
    return this.makeRequest(`/api/chat/messages?roomId=${roomId}&limit=${limit}`);
  }

  static async fetchParticipants(roomId: string): Promise<{ participants: ChatParticipant[] }> {
    return this.makeRequest(`/api/chat/participants?roomId=${roomId}`);
  }

  // NOTE: these methods now accept userId (UUID) and forward it to the API.
  static async sendMessage(roomId: string, username: string, userId: string, message: string, messageType = 'text'): Promise<{ message: ChatMessage }> {
    return this.makeRequest('/api/chat/messages', {
      method: 'POST',
      body: JSON.stringify({ roomId, username, userId, message, messageType }),
    });
  }

  static async joinRoom(roomId: string, username: string, userId: string): Promise<{ participant: ChatParticipant }> {
    try {
      const response = await fetch('/api/chat/participants', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ roomId, username, userId }),
      });

      // Handle username conflict (409) specially - BEFORE checking response.ok
      if (response.status === 409) {
        const conflictData = await response.json();
        if (conflictData.code === 'USERNAME_EXISTS') {
          // Generate a new username and retry
          const newUsername = `User_${Math.random().toString(36).substr(2, 6)}`;
          console.log(`Username conflict resolved: ${username} -> ${newUsername}`);
          
          // Retry with new username
          return this.joinRoom(roomId, newUsername, userId);
        }
      }

      // Only check response.ok for non-409 errors
      if (!response.ok) {
        let errorData;
        try {
          errorData = await response.json();
        } catch {
          errorData = { error: `HTTP ${response.status}: ${response.statusText}` };
        }
        throw new Error(errorData.error || `HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      if (!data.success) {
        throw new Error(data.error || 'API request failed');
      }

      return data;
    } catch (error) {
      console.error('Error in joinRoom:', error);
      throw error;
    }
  }

  static async updateParticipantStatus(roomId: string, username: string, userId: string, isOnline: boolean): Promise<{ participant: ChatParticipant }> {
    return this.makeRequest('/api/chat/participants', {
      method: 'PUT',
      body: JSON.stringify({ roomId, username, userId, isOnline }),
    });
  }

  static async kickParticipant(roomId: string, targetUsername: string, adminUsername: string, adminUserId: string): Promise<{ message: string }> {
    return this.makeRequest('/api/chat/participants', {
      method: 'DELETE',
      body: JSON.stringify({ roomId, targetUsername, adminUsername, adminUserId }),
    });
  }
}

// Main hook
export const useSupabaseChat = (roomId: string): ChatState & ChatActions => {
  // State
  const [state, setState] = useState<ChatState>({
    messages: [],
    participants: [],
    isConnected: false,
    isLoading: false,
    error: null,
    lastMessageId: null,
  });

  // Simple user ID for anonymous users (no authentication needed)
  const [userId] = useState<string>(() => {
    // Generate UUID v4 compatible with browser environment
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  });

  // Refs
  const isMountedRef = useRef(true);

  // Memoized values
  const roomIdRef = useMemo(() => roomId, [roomId]);

  // State setters with error handling
  const setError = useCallback((error: ChatError | null) => {
    if (isMountedRef.current) {
      setState(prev => ({ ...prev, error }));
    }
  }, []);

  const setLoading = useCallback((isLoading: boolean) => {
    if (isMountedRef.current) {
      setState(prev => ({ ...prev, isLoading }));
    }
  }, []);

  const setConnected = useCallback((isConnected: boolean) => {
    if (isMountedRef.current) {
      setState(prev => ({ ...prev, isConnected }));
    }
  }, []);

  // Clear error
  const clearError = useCallback(() => {
    setError(null);
  }, [setError]);

  // Fetch messages with error handling
  const fetchMessages = useCallback(async (limit = MESSAGE_LIMIT) => {
    if (!roomIdRef) return;

    try {
      setLoading(true);
      setError(null);

      const { messages } = await ChatAPIClient.fetchMessages(roomIdRef, limit);

      if (isMountedRef.current) {
        setState(prev => ({
          ...prev,
          messages: messages.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
          lastMessageId: messages.length > 0 ? messages[messages.length - 1].id : null,
        }));
      }
    } catch (error) {
      console.error('Error fetching messages:', error);
      setError(createError('FETCH_MESSAGES_FAILED', error instanceof Error ? error.message : 'Failed to fetch messages'));
    } finally {
      setLoading(false);
    }
  }, [roomIdRef, setLoading, setError]);

  // Fetch participants with error handling
  const fetchParticipants = useCallback(async () => {
    if (!roomIdRef) return;

    try {
      setError(null);

      const { participants } = await ChatAPIClient.fetchParticipants(roomIdRef);

      if (isMountedRef.current) {
        setState(prev => ({ ...prev, participants }));
      }
    } catch (error) {
      console.error('Error fetching participants:', error);
      setError(createError('FETCH_PARTICIPANTS_FAILED', error instanceof Error ? error.message : 'Failed to fetch participants'));
    }
  }, [roomIdRef, setError]);

  // Send message with error handling
  const sendMessage = useCallback(async (
    message: string,
    username: string,
    messageType: 'text' | 'system' | 'file' = 'text'
  ): Promise<ChatMessage> => {
    if (!roomIdRef) {
      throw new Error('Room ID is required');
    }

    if (!username?.trim()) {
      const errMsg = 'Username is required';
      setError(createError('USERNAME_REQUIRED', errMsg));
      throw new Error(errMsg);
    }

    try {
      setError(null);

      const { message: newMessage } = await ChatAPIClient.sendMessage(roomIdRef, username, userId, message, messageType);

      return newMessage;
    } catch (error) {
      console.error('Error sending message:', error);
      const chatError = createError('SEND_MESSAGE_FAILED', error instanceof Error ? error.message : 'Failed to send message');
      setError(chatError);
      throw error;
    }
  }, [roomIdRef, setError, userId]);

  // Join room with error handling
  const joinRoom = useCallback(async (username: string): Promise<ChatParticipant> => {
    if (!roomIdRef) {
      throw new Error('Room ID is required');
    }

    if (!username?.trim()) {
      const errMsg = 'Username is required';
      setError(createError('USERNAME_REQUIRED', errMsg));
      throw new Error(errMsg);
    }

    try {
      setError(null);

      const { participant } = await ChatAPIClient.joinRoom(roomIdRef, username, userId);

      return participant;
    } catch (error) {
      console.error('Error joining room:', error);
      const chatError = createError('JOIN_ROOM_FAILED', error instanceof Error ? error.message : 'Failed to join room');
      setError(chatError);
      throw error;
    }
  }, [roomIdRef, setError, userId]);

  // Update participant status with debouncing
  const updateParticipantStatus = useCallback(async (username: string, isOnline: boolean): Promise<ChatParticipant> => {
    if (!roomIdRef) {
      throw new Error('Room ID is required');
    }

    if (!username?.trim()) {
      const errMsg = 'Username is required';
      setError(createError('USERNAME_REQUIRED', errMsg));
      throw new Error(errMsg);
    }

    try {
      const { participant } = await ChatAPIClient.updateParticipantStatus(roomIdRef, username, userId, isOnline);
      return participant;
    } catch (error) {
      console.error('Error updating participant status:', error);
      throw error;
    }
  }, [roomIdRef, userId, setError]);

  // Kick participant (admin only)
  const kickParticipant = useCallback(async (targetUsername: string, adminUsername: string, adminUserId: string): Promise<void> => {
    if (!roomIdRef) {
      throw new Error('Room ID is required');
    }

    if (!targetUsername?.trim() || !adminUsername?.trim()) {
      const errMsg = 'Target username and admin username are required';
      setError(createError('USERNAME_REQUIRED', errMsg));
      throw new Error(errMsg);
    }

    try {
      setError(null);
      await ChatAPIClient.kickParticipant(roomIdRef, targetUsername, adminUsername, adminUserId);
      
      // Refresh participants list
      await fetchParticipants();
    } catch (error) {
      console.error('Error kicking participant:', error);
      const chatError = createError('KICK_PARTICIPANT_FAILED', error instanceof Error ? error.message : 'Failed to kick participant');
      setError(chatError);
      throw error;
    }
  }, [roomIdRef, setError, fetchParticipants]);

  // Poll the server API rather than exposing a Supabase key in the browser.
  // A successful round trip is what `isConnected` means in polling mode.
  const refresh = useCallback(async () => {
    if (!roomIdRef) return;
    try {
      const [{ messages }, { participants }] = await Promise.all([
        ChatAPIClient.fetchMessages(roomIdRef),
        ChatAPIClient.fetchParticipants(roomIdRef),
      ]);
      if (!isMountedRef.current) return;
      messages.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      setState(prev => ({
        ...prev,
        messages,
        participants,
        lastMessageId: messages.length ? messages[messages.length - 1].id : null,
        isConnected: true,
        error: null,
      }));
    } catch (error) {
      if (!isMountedRef.current) return;
      setConnected(false);
      setError(createError("POLL_FAILED", error instanceof Error ? error.message : "Failed to refresh room"));
    }
  }, [roomIdRef, setConnected, setError]);

  const reconnect = useCallback(async () => {
    await refresh();
  }, [refresh]);

  useEffect(() => {
    if (!roomIdRef) return;
    isMountedRef.current = true;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await refresh();
      if (active) timer = setTimeout(poll, POLL_INTERVAL_MS);
    };
    void poll();
    return () => {
      active = false;
      isMountedRef.current = false;
      clearTimeout(timer);
    };
  }, [roomIdRef, refresh]);

  // Handle page visibility changes
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!roomIdRef) return;

      // Note: We cannot reliably determine username here
      // This functionality should be handled by the component using this hook
      console.log('Visibility changed:', document.visibilityState);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [roomIdRef]);

  // Handle window focus/blur
  useEffect(() => {
    const handleFocus = () => {
      console.log('Window focused');
    };

    const handleBlur = () => {
      console.log('Window blurred');
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);

    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
    };
  }, [roomIdRef]);

  return {
    ...state,
    userId,
    sendMessage,
    joinRoom,
    updateParticipantStatus,
    kickParticipant,
    fetchMessages,
    fetchParticipants,
    reconnect,
    clearError,
  };
};
