const Conversation = require('../models/privateMessage');
const User = require('../models/user');
const Case = require('../models/case');
const { saveNotification } = require('../helpers/saveNotification');

const handlePrivateMessage = async (socket, io) => {
    // Get user's chat list
    socket.on('get_chat_list', async () => {
        try {
            const userId = socket.user._id;
            const userType = socket.user.type;

            let chatPartners = [];
            if (userType === 'client') {
                // Get all lawyers who are team members in client's cases
                const clientCases = await Case.find({ 
                    client_id: userId,
                    case_member_list: { 
                        $elemMatch: { 
                            case_member_type: 'lawyer'
                        }
                    }
                });

                // Extract unique lawyer IDs
                const lawyerIds = new Set();
                clientCases.forEach(caseItem => {
                    caseItem.case_member_list
                        .filter(member => member.case_member_type === 'lawyer')
                        .forEach(member => lawyerIds.add(member.case_member_id.toString()));
                });

                // Get lawyer details
                chatPartners = await User.find({
                    _id: { $in: Array.from(lawyerIds) }
                }).select('username avatar_url type');

            } else if (userType === 'lawyer') {
                // Get all clients from cases where lawyer is assigned or is a team member
                const lawyerCases = await Case.find({
                    $or: [
                        { assigned_lawyer_id: userId },
                        { 
                            case_member_list: { 
                                $elemMatch: { 
                                    case_member_id: userId,
                                    case_member_type: 'lawyer'
                                }
                            }
                        }
                    ]
                });

                // Extract unique client IDs
                const clientIds = new Set(
                    lawyerCases.map(caseItem => caseItem.client_id.toString())
                );

                // Get client details
                chatPartners = await User.find({
                    _id: { $in: Array.from(clientIds) }
                }).select('username avatar_url type');
            }

            socket.emit('chat_list', chatPartners);
        } catch (error) {
            console.error('Error getting chat list:', error);
            socket.emit('chat_list_error', { error: error.message });
        }
    });

    // Handle joining private chat rooms
    socket.on('join_private_chat', async ({ conversationId }) => {
        if (conversationId) {
            socket.join(`private_${conversationId}`);
        }
    });

    // Handle sending private messages
    socket.on('send_private_message', async (data) => {
        try {
            const { conversationId, receiverId, content } = data;
            const senderId = socket.user._id;

            // Verify that these users can chat (client-lawyer relationship exists)
            const canChat = await verifyCanChat(senderId, receiverId);
            if (!canChat) {
                throw new Error('You are not authorized to message this user');
            }

            let conversation;
            if (conversationId) {
                // Existing conversation
                conversation = await Conversation.findById(conversationId);
                if (!conversation) {
                    throw new Error('Conversation not found');
                }
            } else {
                // New conversation
                conversation = await Conversation.findOne({
                    participants: { $all: [senderId, receiverId] }
                });

                if (!conversation) {
                    conversation = await Conversation.create({
                        participants: [senderId, receiverId],
                        messages: []
                    });
                }
            }

            // Add message to conversation
            const newMessage = {
                sender: senderId,
                content,
                timestamp: new Date(),
                readBy: [senderId]
            };

            conversation.messages.push(newMessage);
            conversation.lastMessage = new Date();
            await conversation.save();

            // Emit message to all participants
            io.to(`private_${conversation._id}`).emit('receive_private_message', {
                conversationId: conversation._id,
                message: newMessage
            });

            // Save notification for receiver
            await saveNotification({
                user_id: receiverId,
                title: 'New Message',
                message: `You have a new message from ${socket.user.username}`,
                type: 'new_message'
            });

        } catch (error) {
            console.error('Error sending private message:', error);
            socket.emit('private_message_error', { error: error.message });
        }
    });

    // Handle message read status
    socket.on('mark_messages_read', async ({ conversationId }) => {
        try {
            if (!socket.user || !socket.user._id) {
                throw new Error('User not authenticated');
            }
            const userId = socket.user._id;
            
            // Update all unread messages in the conversation
            await Conversation.updateOne(
                { _id: conversationId },
                { 
                    $addToSet: { 
                        'messages.$[unread].readBy': userId 
                    } 
                },
                {
                    arrayFilters: [
                        { 
                            'unread.readBy': { $ne: userId } 
                        }
                    ]
                }
            );

            socket.emit('messages_marked_read', { conversationId });
        } catch (error) {
            console.error('Error marking messages as read:', error);
            socket.emit('mark_read_error', { error: error.message });
        }
    });
};

// Helper function to verify if two users can chat
async function verifyCanChat(userId1, userId2) {
    try {
        const user1 = await User.findById(userId1);
        const user2 = await User.findById(userId2);

        if (!user1 || !user2) return false;

        // If one is client and other is lawyer
        if (
            (user1.type === 'client' && user2.type === 'lawyer') ||
            (user1.type === 'lawyer' && user2.type === 'client')
        ) {
            const clientId = user1.type === 'client' ? userId1 : userId2;
            const lawyerId = user1.type === 'lawyer' ? userId1 : userId2;

            // Check if lawyer is assigned or is team member in any of client's cases
            const caseExists = await Case.findOne({
                client_id: clientId,
                $or: [
                    { assigned_lawyer_id: lawyerId },
                    {
                        case_member_list: {
                            $elemMatch: {
                                case_member_id: lawyerId,
                                case_member_type: 'lawyer'
                            }
                        }
                    }
                ]
            });

            return !!caseExists;
        }

        return false;
    } catch (error) {
        console.error('Error verifying chat permission:', error);
        return false;
    }
}

module.exports = handlePrivateMessage;