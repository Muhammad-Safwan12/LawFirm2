const express = require('express');
const router = express.Router();
const { test, registerUser, loginUser, readUser } = require('../controllers/authController')

router.post('/login', loginUser)
router.post('/register', registerUser)
// Logout: clear auth cookie
router.post('/logout', (req, res) => {
  res.clearCookie('token', {
    httpOnly: true,
    secure: false,
  });
  res.status(200).json({ message: 'Logged out' });
})

module.exports = router;