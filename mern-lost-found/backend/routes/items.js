const express = require('express');
const Item = require('../models/Item');
const Claim = require('../models/Claim');
const Notification = require('../models/Notification');
const { protect, adminOnly } = require('../middleware/auth');

const router = express.Router();

// @route   GET /api/items
// Query: q, type, category, status
// By default, archived items are hidden unless status=archived is requested
router.get('/', async (req, res) => {
  try {
    const { q, type, category, status } = req.query;
    const filter = {};
    if (type) filter.type = type;
    if (category) filter.category = category;
    if (status) {
      filter.status = status;
    } else {
      // Hide archived from public browse by default
      filter.status = { $ne: 'archived' };
    }
    if (q) {
      filter.$or = [
        { title: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } },
        { location: { $regex: q, $options: 'i' } },
      ];
    }
    const items = await Item.find(filter)
      .populate('postedBy', 'name email usn')
      .sort({ createdAt: -1 });
    res.json(items);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// @route   GET /api/items/stats/summary  (before /:id)
router.get('/stats/summary', async (req, res) => {
  try {
    const [total, open, claimPending, returned, archived, lost, found] = await Promise.all([
      Item.countDocuments({ status: { $ne: 'archived' } }),
      Item.countDocuments({ status: 'open' }),
      Item.countDocuments({ status: 'claim_pending' }),
      Item.countDocuments({ status: 'returned' }),
      Item.countDocuments({ status: 'archived' }),
      Item.countDocuments({ type: 'lost', status: { $ne: 'archived' } }),
      Item.countDocuments({ type: 'found', status: { $ne: 'archived' } }),
    ]);
    res.json({ total, open, claimPending, returned, archived, lost, found });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// @route   GET /api/items/:id
router.get('/:id', async (req, res) => {
  try {
    const item = await Item.findById(req.params.id).populate(
      'postedBy',
      'name email usn'
    );
    if (!item) return res.status(404).json({ message: 'Item not found' });
    res.json(item);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// @route   POST /api/items
router.post('/', protect, async (req, res) => {
  try {
    const { title, description, type, category, location, date, photo } = req.body;
    if (!title || !description || !type || !category || !location || !date) {
      return res.status(400).json({ message: 'Missing required fields' });
    }
    const item = await Item.create({
      title,
      description,
      type,
      category,
      location,
      date,
      photo: photo || null,
      postedBy: req.user._id,
      status: 'open',
    });

    // Suggest match: opposite type, same category, still open
    const match = await Item.findOne({
      _id: { $ne: item._id },
      type: type === 'lost' ? 'found' : 'lost',
      category,
      status: { $nin: ['returned', 'archived'] },
    });
    if (match) {
      await Notification.create({
        user: req.user._id,
        item: item._id,
        message: `Possible match for "${title}": ${match.title}`,
      });
    }

    const populated = await item.populate('postedBy', 'name email usn');
    res.status(201).json(populated);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// @route   PATCH /api/items/:id/archive  — soft delete
// Owner can archive their own open items; admin can archive any item
router.patch('/:id/archive', protect, async (req, res) => {
  try {
    const item = await Item.findById(req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });
    if (item.status === 'archived') {
      return res.status(400).json({ message: 'Item is already archived' });
    }

    const isOwner = String(item.postedBy) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';

    if (!isOwner && !isAdmin) {
      return res.status(403).json({ message: 'Not allowed to archive this item' });
    }

    // Owner can only archive open items (no active claim process)
    if (isOwner && !isAdmin && item.status !== 'open') {
      return res.status(400).json({
        message: 'You can only archive open items. Contact admin if a claim is pending.',
      });
    }

    item.status = 'archived';
    await item.save();

    res.json({ message: 'Item archived', item });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// @route   DELETE /api/items/:id  — hard delete
// Owner can hard-delete their own open items; admin can hard-delete any
// Also removes related claims and notifications
router.delete('/:id', protect, async (req, res) => {
  try {
    const item = await Item.findById(req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });

    const isOwner = String(item.postedBy) === String(req.user._id);
    const isAdmin = req.user.role === 'admin';

    if (!isOwner && !isAdmin) {
      return res.status(403).json({ message: 'Not allowed to delete this item' });
    }

    // Owner can only hard-delete open items
    if (isOwner && !isAdmin && item.status !== 'open') {
      return res.status(400).json({
        message: 'You can only delete open items. Contact admin if a claim is pending or returned.',
      });
    }

    const itemId = item._id;

    // Cleanup related data
    await Promise.all([
      Claim.deleteMany({ item: itemId }),
      Notification.deleteMany({ item: itemId }),
      Item.findByIdAndDelete(itemId),
    ]);

    res.json({ message: 'Item permanently deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
