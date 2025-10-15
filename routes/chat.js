const express = require('express');
const router = express.Router();
const Conversation = require('../models/privateMessage');
const User = require('../models/user');
const Case = require('../models/case');
const { authenticateToken } = require('../middlewares/authMiddleware');

// Get all conversations for the current user
router.get('/', authenticateToken, async (req, res) => {
    try {
        const conversations = await Conversation.find({
            participants: req.user._id
        })
        .populate('participants', 'username email type avatar_url')
        .populate('messages.sender', 'username email type avatar_url')
        .sort({ lastMessage: -1 });

        res.json(conversations);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// Get a specific conversation
router.get('/:id', authenticateToken, async (req, res) => {
    try {
        const conversation = await Conversation.findOne({
            _id: req.params.id,
            participants: req.user._id
        })
        .populate('participants', 'username email type avatar_url')
        .populate('messages.sender', 'username email type avatar_url');

        if (!conversation) {
            return res.status(404).json({ message: 'Conversation not found' });
        }

        res.json(conversation);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// Get or create a conversation with another user
router.post('/with/:userId', authenticateToken, async (req, res) => {
    try {
        const otherUser = await User.findById(req.params.userId);
        if (!otherUser) {
            return res.status(404).json({ message: 'User not found' });
        }

        let conversation = await Conversation.findOne({
            participants: { $all: [req.user._id, otherUser._id] }
        })
        .populate('participants', 'username email type avatar_url')
        .populate('messages.sender', 'username email type avatar_url');

        if (!conversation) {
            conversation = await Conversation.create({
                participants: [req.user._id, otherUser._id],
                messages: []
            });
            conversation = await Conversation.findById(conversation._id)
                .populate('participants', 'username email type avatar_url')
                .populate('messages.sender', 'username email type avatar_url');
        }

        res.json(conversation);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// Delete a conversation
router.delete('/:id', authenticateToken, async (req, res) => {
    try {
        const conversation = await Conversation.findOne({
            _id: req.params.id,
            participants: req.user._id
        });

        if (!conversation) {
            return res.status(404).json({ message: 'Conversation not found' });
        }

        await Conversation.deleteOne({ _id: conversation._id });
        res.json({ message: 'Conversation deleted' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// Get available users to chat with (based on case assignments)
router.get('/available-users', authenticateToken, async (req, res) => {
    try {
        const user = req.user;
        const userSet = new Map(); // key: userId string, value: user object

        if (user.type === 'client') {
            // All assigned lawyers/team members from client's cases
            const cases = await Case.find({ client_id: user._id })
                .populate('assigned_lawyer_id', 'username email type avatar_url')
                .populate('case_member_list.case_member_id', 'username email type avatar_url')
                .exec();

            cases.forEach(case_ => {
                if (case_.assigned_lawyer_id) {
                    const u = case_.assigned_lawyer_id;
                    userSet.set(String(u._id), u);
                }
                (case_.case_member_list || []).forEach(m => {
                    if (m.case_member_id && m.case_member_type === 'lawyer') {
                        const u = m.case_member_id;
                        userSet.set(String(u._id), u);
                    }
                });
            });

            // Additionally include all registered lawyers to allow initiating new chats
            const allLawyers = await User.find({ type: 'lawyer' }).select('username email type avatar_url');
            allLawyers.forEach(u => {
                if (String(u._id) !== String(user._id)) {
                    userSet.set(String(u._id), u);
                }
            });
        } else if (user.type === 'lawyer') {
            // Get all cases where the user is the assigned lawyer
            const cases = await Case.find({
                    $or: [
                        { assigned_lawyer_id: user._id },
                        { 'case_member_list': { $elemMatch: { case_member_id: user._id, case_member_type: 'lawyer' } } }
                    ]
                })
                .populate('client_id', 'username email type avatar_url')
                .exec();

            // Add clients to the set
            cases.forEach(case_ => {
                if (case_.client_id) {
                    const u = case_.client_id;
                    userSet.set(String(u._id), u);
                }
            });
        }

        const uniqueUsers = Array.from(userSet.values());

        res.json(uniqueUsers);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

module.exports = router;
        