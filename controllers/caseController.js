const Case = require('../models/case');
const User = require('../models/user');
const CaseApplication = require('../models/caseApplication');
const { saveNotification } = require('../helpers/saveNotification');
const getUserInfo = require('../helpers/getUserInfo');
const mongoose = require('mongoose');

// Get cases based on user type
const getCases = async (req, res) => {
    console.log('getCases function called');
    try {
        const { userId, type } = getUserInfo(res);
        console.log('Getting cases for user:', { userId, type });
        
        let cases = [];
        
        switch (type) {
            case 'client':
                // Clients see their own cases
                cases = await Case.find({ client_id: userId })
                    .populate('assigned_lawyer_id', 'username email type avatar_url')
                    .populate('client_id', 'username email type avatar_url')
                    .populate('case_member_list.case_member_id', 'username email type avatar_url');
                break;

            case 'lawyer':
                // Lawyers see cases they're assigned to or can apply for
                const lawyer = await User.findById(userId);
                console.log('Lawyer ID:', userId);
                console.log('Lawyer found:', lawyer);

                // Get cases where lawyer is assigned or a team member (always allowed)
                console.log('Searching for cases with lawyer ID:', userId);
                const assignedCases = await Case.find({
                    $or: [
                        { assigned_lawyer_id: new mongoose.Types.ObjectId(userId) },
                        { 'case_member_list': { 
                            $elemMatch: { 
                                case_member_id: new mongoose.Types.ObjectId(userId),
                                case_member_type: 'lawyer'
                            }
                        }}
                    ]
                })
                    .populate('client_id', 'username email type avatar_url')
                    .populate('assigned_lawyer_id', 'username email type avatar_url')
                    .populate('case_member_list.case_member_id', 'username email type avatar_url');

                // Only verified lawyers can see available open cases
                let availableCases = [];
                if (lawyer && lawyer.isVerified) {
                    // Map lawyer specializations to case types
                    const specializationToCaseType = {
                    'Criminal Law': 'Criminal',
                    'Family Law': 'Family',
                    'Corporate Law': 'Corporate',
                    'Civil Law': 'Civil',
                    'Property Law': 'Real Estate',
                    'Real Estate': 'Real Estate',
                    'Real Estate Law': 'Real Estate',
                    'Intellectual Property Law': 'Intellectual Property',
                    'Intellectual Property': 'Intellectual Property',
                    'Employment Law': 'Employment',
                    'Tax Law': 'Tax',
                    'Immigration Law': 'Immigration',
                    'Constitutional Law': 'Criminal',
                    'Human Rights': 'Criminal',
                    'Divorce Law': 'Family',
                    'Child Custody': 'Family',
                    'Drug Law': 'Criminal',
                    'Traffic Law': 'Criminal',
                    'Contract Law': 'Corporate',
                    'Environmental Law': 'Civil'
                    };
                    // Convert lawyer specializations to case types
                    const matchingCaseTypes = (lawyer.specializations || [])
                        .map(spec => specializationToCaseType[spec])
                        .filter(type => type);

                    // Get available cases (matching specializations)
                    availableCases = await Case.find({
                        case_status: 'Open',
                        case_type: { $in: matchingCaseTypes }
                    })
                        .populate('client_id', 'username email type avatar_url')
                        .populate('assigned_lawyer_id', 'username email type avatar_url')
                        .populate('case_member_list.case_member_id', 'username email type avatar_url');
                }

                cases = [...assignedCases, ...availableCases];
                break;

            case 'admin':
                // Admins see all cases
                cases = await Case.find({})
                    .populate('client_id', 'username email type avatar_url')
                    .populate('assigned_lawyer_id', 'username email type avatar_url')
                    .populate('case_member_list.case_member_id', 'username email type avatar_url');
                break;

            default:
                return res.status(403).json({
                    error: 'Unauthorized access'
                });
        }

        res.status(200).json(cases);
    } catch (error) {
        console.error('Error fetching cases:', error);
        res.status(500).json({
            error: 'Failed to fetch cases'
        });
    }
};

// Create a new case
const createCase = async (req, res) => {
    try {
        const { userId, type } = getUserInfo(res);
        if (type !== 'client') {
            return res.status(403).json({ error: 'Only clients can create cases' });
        }

        const newCase = new Case({
            ...req.body,
            client_id: userId,
            case_status: 'Open',
            created_at: new Date()
        });

        await newCase.save();
        res.status(201).json(newCase);
    } catch (error) {
        console.error('Error creating case:', error);
        res.status(500).json({ error: 'Failed to create case' });
    }
};

// Update case details
const updateCase = async (req, res) => {
    try {
        const { userId, type } = getUserInfo(res);
        const { caseId } = req.params;

        const caseToUpdate = await Case.findById(caseId);
        if (!caseToUpdate) {
            return res.status(404).json({ error: 'Case not found' });
        }

        // Check permissions
        if (type === 'client' && caseToUpdate.client_id.toString() !== userId) {
            return res.status(403).json({ error: 'Unauthorized access' });
        }
        if (type === 'lawyer' && caseToUpdate.assigned_lawyer_id.toString() !== userId) {
            return res.status(403).json({ error: 'Unauthorized access' });
        }
        if (type !== 'admin' && type !== 'client' && type !== 'lawyer') {
            return res.status(403).json({ error: 'Unauthorized access' });
        }

        const updatedCase = await Case.findByIdAndUpdate(
            caseId,
            { ...req.body, updated_at: new Date() },
            { new: true }
        );

        res.status(200).json(updatedCase);
    } catch (error) {
        console.error('Error updating case:', error);
        res.status(500).json({ error: 'Failed to update case' });
    }
};

// Apply for a case (lawyers only)
const applyForCase = async (req, res) => {
    try {
        const { userId, type } = getUserInfo(res);
        const { caseId } = req.params;

        if (type !== 'lawyer') {
            return res.status(403).json({ error: 'Only lawyers can apply for cases' });
        }

        const lawyer = await User.findById(userId);
        if (!lawyer.isVerified) {
            return res.status(403).json({ error: 'Lawyer must be verified to apply for cases' });
        }

        const caseToApply = await Case.findById(caseId);
        if (!caseToApply) {
            return res.status(404).json({ error: 'Case not found' });
        }

        if (caseToApply.case_status !== 'Open') {
            return res.status(400).json({ error: 'This case is not open for applications' });
        }

        // Check if already applied
        const existingApplication = await CaseApplication.findOne({
            case_id: caseId,
            lawyer_id: userId
        });

        if (existingApplication) {
            return res.status(400).json({ error: 'You have already applied for this case' });
        }

        // Create new application
        const application = new CaseApplication({
            case_id: caseId,
            lawyer_id: userId,
            status: 'Pending',
            applied_at: new Date()
        });

        await application.save();

        // Save notification for case owner
        await saveNotification({
            user_id: caseToApply.client_id,
            title: 'New Case Application',
            message: `A lawyer has applied for your case: ${caseToApply.case_title}`,
            type: 'case_application'
        });

        res.status(201).json(application);
    } catch (error) {
        console.error('Error applying for case:', error);
        res.status(500).json({ error: 'Failed to apply for case' });
    }
};

// Accept a case application
const acceptApplication = async (req, res) => {
    try {
        const { userId, type } = getUserInfo(res);
        const { caseId, applicationId } = req.params;

        const caseItem = await Case.findById(caseId);
        if (!caseItem) {
            return res.status(404).json({ error: 'Case not found' });
        }

        // Check if user is case owner
        if (type !== 'client' || caseItem.client_id.toString() !== userId) {
            return res.status(403).json({ error: 'Only case owner can accept applications' });
        }

        const application = await CaseApplication.findById(applicationId);
        if (!application) {
            return res.status(404).json({ error: 'Application not found' });
        }

        // Update case with assigned lawyer
        const updatedCase = await Case.findByIdAndUpdate(
            caseId,
            {
                assigned_lawyer_id: application.lawyer_id,
                case_status: 'In Progress',
                updated_at: new Date()
            },
            { new: true }
        );

        // Update application status
        application.status = 'Accepted';
        application.updated_at = new Date();
        await application.save();

        // Update other applications as rejected
        await CaseApplication.updateMany(
            {
                case_id: caseId,
                _id: { $ne: applicationId }
            },
            {
                status: 'Rejected',
                updated_at: new Date()
            }
        );

        // Save notification for accepted lawyer
        await saveNotification({
            user_id: application.lawyer_id,
            title: 'Case Application Accepted',
            message: `Your application for case "${caseItem.case_title}" has been accepted!`,
            type: 'application_accepted'
        });

        res.status(200).json(updatedCase);
    } catch (error) {
        console.error('Error accepting application:', error);
        res.status(500).json({ error: 'Failed to accept application' });
    }
};

// Get applications for a case
const getCaseApplications = async (req, res) => {
    try {
        const { userId, type } = getUserInfo(res);
        const { caseId } = req.params;

        const caseItem = await Case.findById(caseId);
        if (!caseItem) {
            return res.status(404).json({ error: 'Case not found' });
        }

        // Check permissions
        if (type === 'client' && caseItem.client_id.toString() !== userId) {
            return res.status(403).json({ error: 'Unauthorized access' });
        }
        if (type !== 'admin' && type !== 'client') {
            return res.status(403).json({ error: 'Unauthorized access' });
        }

        const applications = await CaseApplication.find({ case_id: caseId })
            .populate('lawyer_id', 'username email type avatar_url specializations');

        res.status(200).json(applications);
    } catch (error) {
        console.error('Error fetching case applications:', error);
        res.status(500).json({ error: 'Failed to fetch case applications' });
    }
};

const controller = {
    getCases,
    createCase,
    updateCase,
    applyForCase,
    acceptApplication,
    getCaseApplications
};

// Debug logging
console.log('Exporting case controller with functions:', Object.keys(controller));
console.log('getCases type:', typeof getCases);
console.log('createCase type:', typeof createCase);
console.log('updateCase type:', typeof updateCase);
console.log('applyForCase type:', typeof applyForCase);
console.log('acceptApplication type:', typeof acceptApplication);
console.log('getCaseApplications type:', typeof getCaseApplications);

module.exports = controller;