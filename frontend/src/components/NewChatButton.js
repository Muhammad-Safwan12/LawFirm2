import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { PlusIcon } from '@heroicons/react/24/outline';

const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:9000';

const NewChatButton = () => {
    const [isOpen, setIsOpen] = useState(false);
    const [availableUsers, setAvailableUsers] = useState([]);
    const [loading, setLoading] = useState(false);
    const navigate = useNavigate();

    useEffect(() => {
        if (isOpen) {
            loadAvailableUsers();
        }
    }, [isOpen]);

    const loadAvailableUsers = async () => {
        try {
            setLoading(true);
            const response = await axios.get(`${API_URL}/api/chat/available-users`, {
                withCredentials: true
            });
            setAvailableUsers(response.data);
        } catch (error) {
            console.error('Error loading available users:', error);
        } finally {
            setLoading(false);
        }
    };

    const startChat = async (userId) => {
        try {
            const response = await axios.post(
                `${API_URL}/api/chat/with/${userId}`,
                {},
                { withCredentials: true }
            );
            navigate(`/messages/${response.data._id}`);
            setIsOpen(false);
        } catch (error) {
            console.error('Error starting chat:', error);
        }
    };

    return (
        <div className="relative">
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="flex items-center px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
            >
                <PlusIcon className="w-5 h-5 mr-2" />
                New Chat
            </button>

            {isOpen && (
                <div className="absolute left-0 mt-2 w-64 bg-white rounded-lg shadow-lg z-50">
                    <div className="p-4">
                        <h3 className="text-lg font-semibold mb-4">Start a new chat</h3>
                        {loading ? (
                            <p className="text-gray-500">Loading...</p>
                        ) : availableUsers.length === 0 ? (
                            <p className="text-gray-500">No users available to chat with</p>
                        ) : (
                            <ul className="space-y-2">
                                {availableUsers.map((user) => (
                                    <li key={user._id}>
                                        <button
                                            onClick={() => startChat(user._id)}
                                            className="w-full text-left px-3 py-2 hover:bg-gray-100 rounded-lg transition-colors"
                                        >
                                            <div className="flex items-center">
                                            <div className="w-8 h-8 bg-blue-500 rounded-full flex items-center justify-center text-white">
                                                {(user.username || user.name || '?')[0].toUpperCase()}
                                            </div>
                                                <div className="ml-3">
                                                    <p className="font-medium">{user.username || user.name}</p>
                                                    <p className="text-sm text-gray-500 capitalize">
                                                        {user.type}
                                                    </p>
                                                </div>
                                            </div>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default NewChatButton;