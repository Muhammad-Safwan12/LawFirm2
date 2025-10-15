import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import axios from 'axios';
import { useAuth } from '../contexts/AuthContext';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:9000';

const Messages = () => {
  const { id: conversationId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [availableUsers, setAvailableUsers] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const socketRef = useRef(null);

  const socket = useMemo(() => {
    if (!user) return null;
    const token = document.cookie.split('; ').find(c => c.startsWith('token='))?.split('=')[1];
    return io(API_URL, {
      withCredentials: true,
      query: token ? { token } : undefined
    });
  }, [user]);

  useEffect(() => {
    if (!socket) return;
    socketRef.current = socket;

    socket.on('connect', () => {
      // eslint-disable-next-line no-console
      console.log('Socket connected');
      if (conversationId) {
        socket.emit('join_private_chat', { conversationId });
      }
    });

    socket.on('connect_error', (err) => {
      // eslint-disable-next-line no-console
      console.error('Socket connect error', err);
    });

    socket.on('receive_private_message', ({ conversationId: convId, message }) => {
      if (!conversationId || convId === conversationId) {
        setMessages(prev => [...prev, message]);
      }
    });

    return () => {
      socket.off('receive_private_message');
      socket.disconnect();
    };
  }, [socket, conversationId]);

  useEffect(() => {
    const loadConversation = async () => {
      if (!conversationId) return;
      try {
        const res = await axios.get(`${API_URL}/api/chat/${conversationId}`, { withCredentials: true });
        setConversation(res.data);
        setMessages(res.data.messages || []);
      } catch (e) {
        // eslint-disable-next-line no-console
        console.error('Failed to load conversation', e);
      }
    };
    loadConversation();
  }, [conversationId]);

  useEffect(() => {
    const loadAvailable = async () => {
      try {
        const res = await axios.get(`${API_URL}/api/chat/available-users`, { withCredentials: true });
        const list = res.data || [];
        setAvailableUsers(list);
        if (!conversationId && list.length === 1) {
          setSelectedUserId(list[0]._id);
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.error('Failed to load available users', e);
      }
    };
    loadAvailable();
  }, [conversationId]);

  // Merge any existing conversations' partners into the available users list
  useEffect(() => {
    const loadConversations = async () => {
      try {
        const res = await axios.get(`${API_URL}/api/chat`, { withCredentials: true });
        const convs = res.data || [];
        const partnerMap = new Map();
        availableUsers.forEach(u => partnerMap.set(u._id, u));
        convs.forEach(c => {
          (c.participants || []).forEach(p => {
            if (p._id !== user?.userId) {
              partnerMap.set(p._id, p);
            }
          });
        });
        setAvailableUsers(Array.from(partnerMap.values()));
      } catch (e) {
        // eslint-disable-next-line no-console
        console.error('Failed to load conversations', e);
      }
    };
    if (user) {
      loadConversations();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const ensureConversationThenSend = async () => {
    const text = input.trim();
    if (!text) return;
    try {
      let convId = conversationId;
      let receiverId = (conversation?.participants || []).find(p => p._id !== user.userId)?._id;

      // If no conversation yet, create one using selected user
      if (!convId) {
        if (!selectedUserId) return; // need a target
        const res = await axios.post(`${API_URL}/api/chat/with/${selectedUserId}`, {}, { withCredentials: true });
        const conv = res.data;
        convId = conv._id;
        setConversation(conv);
        setMessages(conv.messages || []);
        // join the new room
        if (socketRef.current) {
          socketRef.current.emit('join_private_chat', { conversationId: convId });
        }
        // navigate to the new conversation route for consistency
        navigate(`/messages/${convId}`);
        receiverId = (conv.participants || []).find(p => p._id !== user.userId)?._id;
      }

      // Emit through socket
      if (socketRef.current && convId) {
        socketRef.current.emit('send_private_message', {
          conversationId: convId,
          content: text,
          receiverId,
        });
        setInput('');
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('Failed to send message', e);
    }
  };

  return (
    <div className="flex h-full gap-4">
      {/* Left pane: available users when no conversation selected */}
      <div className="w-64 bg-secondary-700 rounded-lg border border-secondary-600 p-3 hidden md:block">
        <h3 className="text-white font-semibold mb-3">Chats</h3>
        <div className="space-y-1">
          {availableUsers.map(u => (
            <button
              key={u._id}
              onClick={() => setSelectedUserId(u._id)}
              className={`w-full text-left px-3 py-2 rounded-md ${selectedUserId === u._id ? 'bg-primary-600 text-white' : 'text-secondary-200 hover:bg-secondary-600'}`}
            >
              {u.username || u.name}
            </button>
          ))}
          {availableUsers.length === 0 && (
            <div className="text-sm text-secondary-400">No available users</div>
          )}
        </div>
      </div>

      {/* Right pane: conversation */}
      <div className="flex-1 flex flex-col bg-secondary-700 rounded-lg border border-secondary-600">
        <div className="p-4 border-b border-secondary-600 flex items-center justify-between">
          <h2 className="text-white font-semibold">{(() => {
            const partner = (conversation?.participants || availableUsers).find(p => p?._id && p._id !== user?.userId);
            return partner?.username || partner?.name || 'Messages';
          })()}</h2>
          {!conversationId && (
            <select
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="px-2 py-1 bg-secondary-800 text-white border border-secondary-600 rounded"
            >
              <option value="">Select user</option>
              {availableUsers.map(u => (
                <option key={u._id} value={u._id}>{u.username || u.name}</option>
              ))}
            </select>
          )}
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((m, idx) => (
            <div key={idx} className={`max-w-[70%] ${m.sender === user.userId ? 'ml-auto bg-primary-600' : 'mr-auto bg-secondary-600'} text-white px-3 py-2 rounded-lg`}>
              {m.content}
            </div>
          ))}
        </div>
        <div className="p-4 border-t border-secondary-600 flex gap-2">
          <input
            className="flex-1 px-3 py-2 rounded-md bg-secondary-800 text-white border border-secondary-600"
            placeholder="Type a message..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') ensureConversationThenSend(); }}
          />
          <button onClick={ensureConversationThenSend} className="btn-primary">Send</button>
        </div>
      </div>
    </div>
  );
};

export default Messages;
            