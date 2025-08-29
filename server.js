const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const JWT_SECRET = 'your_jwt_secret_key'; // Replace with a secure key

// MongoDB Connection (Update with MongoDB Atlas connection string)
mongoose.connect('mongodb+srv://<username>:<password>@cluster0.mongodb.net/coin_miner?retryWrites=true&w=majority', {
    useNewUrlParser: true,
    useUnifiedTopology: true
}).then(() => {
    console.log('Connected to MongoDB');
}).catch(err => {
    console.error('MongoDB connection error:', err);
    process.exit(1); // Exit if MongoDB fails to connect
});

// User Schema
const userSchema = new mongoose.Schema({
    username: { type: String, unique: true, required: true },
    password: { type: String, required: true },
    inviteCode: { type: String, unique: true },
    referrals: [String],
    gameState: {
        coins: { type: Number, default: 0 },
        hashrate: { type: Number, default: 1 },
        cps: { type: Number, default: 0.00833 },
        level: { type: Number, default: 1 },
        miningActive: { type: Boolean, default: false },
        miningStartTime: { type: Number, default: null },
        totalMiningTime: { type: Number, default: 0 },
        lastUpdate: { type: Number, default: Date.now },
        boostActive: { type: Boolean, default: false },
        boostEndTime: { type: Number, default: null },
        boostCooldown: { type: Number, default: null },
        upgrades: [{
            name: String,
            cost: Number,
            multiplier: Number,
            max: Number,
            owned: { type: Number, default: 0 }
        }],
        referrals: [String],
        inviteCode: String
    }
});

const User = mongoose.model('User', userSchema);

// Middleware to verify JWT
function authenticateToken(req, res, next) {
    const token = req.headers['authorization']?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Unauthorized: No token provided' });
    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) return res.status(403).json({ error: 'Invalid token' });
        req.user = user;
        next();
    });
}

// Register
app.post('/api/register', async (req, res) => {
    const { username, password, inviteCode } = req.body;
    if (!username || username.length < 3 || !password || password.length < 6) {
        return res.status(400).json({ error: 'Username (min 3 chars) and password (min 6 chars) required' });
    }
    try {
        const existingUser = await User.findOne({ username });
        if (existingUser) return res.status(400).json({ error: 'Username already exists' });

        const hashedPassword = await bcrypt.hash(password, 10);
        const newInviteCode = Math.random().toString(36).substr(2, 8).toUpperCase();
        const user = new User({
            username,
            password: hashedPassword,
            inviteCode: newInviteCode,
            referrals: [],
            gameState: {
                coins: 0,
                hashrate: 1,
                cps: 0.00833,
                level: 1,
                miningActive: false,
                miningStartTime: null,
                totalMiningTime: 0,
                lastUpdate: Date.now(),
                boostActive: false,
                boostEndTime: null,
                boostCooldown: null,
                upgrades: [
                    { name: 'Pickaxe', cost: 10, multiplier: 1.5, max: 5, owned: 0 },
                    { name: 'Drill', cost: 50, multiplier: 2, max: 3, owned: 0 },
                    { name: 'Excavator', cost: 200, multiplier: 3, max: 2, owned: 0 },
                    { name: 'Quantum Miner', cost: 1000, multiplier: 5, max: 1, owned: 0 }
                ],
                referrals: [],
                inviteCode: newInviteCode
            }
        });

        if (inviteCode) {
            const referrer = await User.findOne({ inviteCode });
            if (referrer && referrer.referrals.length < 5) {
                referrer.referrals.push(username);
                referrer.gameState.referrals.push(username);
                let multiplier = 1;
                referrer.gameState.upgrades.forEach(up => {
                    multiplier *= Math.pow(up.multiplier, up.owned);
                });
                const referralBonus = 1 + (referrer.gameState.referrals.length * 0.1);
                const boostMultiplier = referrer.gameState.boostActive && referrer.gameState.boostEndTime > Date.now() ? 2 : 1;
                referrer.gameState.cps = referrer.gameState.hashrate * multiplier * 0.00833 * referralBonus * boostMultiplier;
                await referrer.save();
            }
        }

        await user.save();
        const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: '1h' });
        res.json({ token });
    } catch (error) {
        console.error('Error registering:', error);
        res.status(500).json({ error: 'Server error during registration' });
    }
});

// Login
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ error: 'Username and password required' });
    }
    try {
        const user = await User.findOne({ username });
        if (!user || !(await bcrypt.compare(password, user.password))) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }
        const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: '1h' });
        res.json({ token });
    } catch (error) {
        console.error('Error logging in:', error);
        res.status(500).json({ error: 'Server error during login' });
    }
});

// Get game state
app.get('/api/game/:username', authenticateToken, async (req, res) => {
    if (req.user.username !== req.params.username) {
        return res.status(403).json({ error: 'Unauthorized' });
    }
    try {
        const user = await User.findOne({ username: req.params.username });
        if (user) {
            res.json(user.gameState);
        } else {
            res.status(404).json({ error: 'User not found' });
        }
    } catch (error) {
        console.error('Error fetching game state:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Save game state
app.post('/api/game/:username', authenticateToken, async (req, res) => {
    if (req.user.username !== req.params.username) {
        return res.status(403).json({ error: 'Unauthorized' });
    }
    try {
        const user = await User.findOne({ username: req.params.username });
        if (user) {
            user.gameState = req.body;
            await user.save();
            res.json({ success: true });
        } else {
            res.status(404).json({ error: 'User not found' });
        }
    } catch (error) {
        console.error('Error saving game:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Buy upgrade
app.post('/api/upgrade/:username/:index', authenticateToken, async (req, res) => {
    if (req.user.username !== req.params.username) {
        return res.status(403).json({ error: 'Unauthorized' });
    }
    try {
        const user = await User.findOne({ username: req.params.username });
        if (user) {
            const index = parseInt(req.params.index);
            const up = user.gameState.upgrades[index];
            const cost = req.body.cost;
            if (user.gameState.coins >= cost && up.owned < up.max) {
                user.gameState.coins -= cost;
                up.owned++;
                let multiplier = 1;
                user.gameState.upgrades.forEach(u => {
                    multiplier *= Math.pow(u.multiplier, u.owned);
                });
                const referralBonus = 1 + (user.gameState.referrals.length * 0.1);
                const boostMultiplier = user.gameState.boostActive && user.gameState.boostEndTime > Date.now() ? 2 : 1;
                user.gameState.cps = user.gameState.hashrate * multiplier * 0.00833 * referralBonus * boostMultiplier;
                await user.save();
                res.json({ success: true });
            } else {
                res.status(400).json({ error: 'Insufficient coins or max upgrades' });
            }
        } else {
            res.status(404).json({ error: 'User not found' });
        }
    } catch (error) {
        console.error('Error buying upgrade:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Ad reward
app.post('/api/ad-reward/:username', authenticateToken, async (req, res) => {
    if (req.user.username !== req.params.username) {
        return res.status(403).json({ error: 'Unauthorized' });
    }
    try {
        const user = await User.findOne({ username: req.params.username });
        if (user) {
            user.gameState.coins += 1;
            await user.save();
            res.json({ success: true });
        } else {
            res.status(404).json({ error: 'User not found' });
        }
    } catch (error) {
        console.error('Error rewarding ad:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Withdraw coins
app.post('/api/withdraw/:username', authenticateToken, async (req, res) => {
    if (req.user.username !== req.params.username) {
        return res.status(403).json({ error: 'Unauthorized' });
    }
    try {
        const user = await User.findOne({ username: req.params.username });
        if (user) {
            const { method, address, amount } = req.body;
            if (user.gameState.coins >= amount) {
                user.gameState.coins -= amount;
                // Integrate with crypto payment gateway (e.g., Coinbase Commerce) here
                console.log(`Withdrawal requested: ${amount} coins via ${method} to ${address}`);
                await user.save();
                res.json({ success: true });
            } else {
                res.status(400).json({ error: 'Insufficient coins' });
            }
        } else {
            res.status(404).json({ error: 'User not found' });
        }
    } catch (error) {
        console.error('Error withdrawing:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Reset game
app.post('/api/reset/:username', authenticateToken, async (req, res) => {
    if (req.user.username !== req.params.username) {
        return res.status(403).json({ error: 'Unauthorized' });
    }
    try {
        const user = await User.findOne({ username: req.params.username });
        if (user) {
            user.gameState = {
                coins: 0,
                hashrate: 1,
                cps: 0.00833,
                level: 1,
                miningActive: false,
                miningStartTime: null,
                totalMiningTime: 0,
                lastUpdate: Date.now(),
                boostActive: false,
                boostEndTime: null,
                boostCooldown: null,
                upgrades: [
                    { name: 'Pickaxe', cost: 10, multiplier: 1.5, max: 5, owned: 0 },
                    { name: 'Drill', cost: 50, multiplier: 2, max: 3, owned: 0 },
                    { name: 'Excavator', cost: 200, multiplier: 3, max: 2, owned: 0 },
                    { name: 'Quantum Miner', cost: 1000, multiplier: 5, max: 1, owned: 0 }
                ],
                referrals: user.gameState.referrals,
                inviteCode: user.gameState.inviteCode
            };
            await user.save();
            res.json(user.gameState);
        } else {
            res.status(404).json({ error: 'User not found' });
        }
    } catch (error) {
        console.error('Error resetting game:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// Leaderboard
app.get('/api/leaderboard', authenticateToken, async (req, res) => {
    try {
        const users = await User.find().sort({ 'gameState.coins': -1 }).limit(10);
        res.json(users);
    } catch (error) {
        console.error('Error fetching leaderboard:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

app.listen(process.env.PORT || 3000, () => console.log('Server running on port ' + (process.env.PORT || 3000)));