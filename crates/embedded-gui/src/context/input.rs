#![allow(unused_imports)]

#[cfg(not(feature = "std"))]
use crate::math::F32Ext as _;
use crate::{
    geometry::Rect,
    haptics::HapticPattern,
    input::{
        InputEvent, NavDirection, PointerState, UiEvent, UiEventFilter, WidgetDispatchPolicy,
        WidgetEvent, WidgetEventKind,
    },
    state::{FeedTimelineState, ListState, ScrollState, SliderState, TabsState},
    style::{VisualState, WidgetStyle},
    widget::{EventPhase, EventPolicy, WidgetId},
    widgets::{KeyboardLayout, RollerSelection, WidgetKind, WidgetNode, TEXTAREA_CAPACITY},
    Block,
};

// Gated like the definition: a roller is a `rich-widgets` kind, so the row geometry it shares with the
// renderer only exists there. Importing it unconditionally is what broke `--no-default-features`, where
// `cargo check` reported "unresolved imports crate::widgets::roller_row, crate::widgets::ROLLER_ROWS".
#[cfg(feature = "rich-widgets")]
use crate::widgets::{roller_row, KeypadKey, ROLLER_ROWS};

use super::*;

impl<'a, const NODES: usize, const EVENTS: usize, const DIRTY: usize>
    GuiContext<'a, NODES, EVENTS, DIRTY>
{
    pub fn handle_input(&mut self, event: InputEvent) -> Result<(), GuiError> {
        match event {
            InputEvent::Home => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.set_textarea_cursor_line_home(_id)?;
                        return Ok(());
                    }
                }
                Ok(())
            }
            InputEvent::End => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.set_textarea_cursor_line_end(_id)?;
                        return Ok(());
                    }
                }
                Ok(())
            }
            InputEvent::WordLeft => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.move_textarea_cursor_word(_id, -1)?;
                        return Ok(());
                    }
                }
                Ok(())
            }
            InputEvent::WordRight => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.move_textarea_cursor_word(_id, 1)?;
                        return Ok(());
                    }
                }
                Ok(())
            }
            InputEvent::Undo => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.textarea_undo(_id)?;
                    }
                }
                Ok(())
            }
            InputEvent::Redo => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.textarea_redo(_id)?;
                    }
                }
                Ok(())
            }
            InputEvent::SelectLeft => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.move_textarea_cursor_select(_id, -1)?;
                        return Ok(());
                    }
                }
                Ok(())
            }
            InputEvent::SelectRight => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.move_textarea_cursor_select(_id, 1)?;
                        return Ok(());
                    }
                }
                Ok(())
            }
            InputEvent::SelectHome => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.set_textarea_cursor_line_home_select(_id)?;
                        return Ok(());
                    }
                }
                Ok(())
            }
            InputEvent::SelectEnd => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.set_textarea_cursor_line_end_select(_id)?;
                        return Ok(());
                    }
                }
                Ok(())
            }
            InputEvent::SelectWordLeft => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.move_textarea_cursor_word_select(_id, -1)?;
                        return Ok(());
                    }
                }
                Ok(())
            }
            InputEvent::SelectWordRight => {
                if let Some(_id) = self.focus {
                    #[cfg(feature = "rich-widgets")]
                    if matches!(
                        self.node(_id).map(|n| n.kind),
                        Some(WidgetKind::TextArea { .. })
                    ) {
                        self.move_textarea_cursor_word_select(_id, 1)?;
                        return Ok(());
                    }
                }
                Ok(())
            }
            InputEvent::Up => {
                if !self.adjust_focused_selection(-1)?
                    && !self.move_focus_direction(NavDirection::Up)?
                {
                    self.focus_prev()?;
                }
                Ok(())
            }
            InputEvent::Down => {
                if !self.adjust_focused_selection(1)?
                    && !self.move_focus_direction(NavDirection::Down)?
                {
                    self.focus_next()?;
                }
                Ok(())
            }
            InputEvent::Left => {
                if !self.adjust_focused_scalar(-1.0)?
                    && !self.move_focus_direction(NavDirection::Left)?
                {
                    self.focus_prev()?;
                }
                Ok(())
            }
            InputEvent::Right => {
                if !self.adjust_focused_scalar(1.0)?
                    && !self.move_focus_direction(NavDirection::Right)?
                {
                    self.focus_next()?;
                }
                Ok(())
            }
            InputEvent::Encoder { delta } if delta > 0 => {
                if !self.adjust_focused_selection(1)? {
                    self.focus_next()?;
                }
                Ok(())
            }
            InputEvent::Encoder { delta } if delta < 0 => {
                if !self.adjust_focused_selection(-1)? {
                    self.focus_prev()?;
                }
                Ok(())
            }
            InputEvent::Select => {
                if let Some(id) = self.focus {
                    match self.key_bindings_for(id).select {
                        KeyBindingAction::Default | KeyBindingAction::Activate => {
                            self.handle_select_activation(id)?
                        }
                        KeyBindingAction::Back => self.handle_back_action()?,
                        KeyBindingAction::Ignore => {}
                    }
                }
                Ok(())
            }
            InputEvent::SelectPressed => {
                if let Some(id) = self.focus {
                    if self.key_input_policy_for(id).raw_select {
                        self.dispatch_key_pressed(id)?;
                    }
                }
                Ok(())
            }
            InputEvent::SelectReleased => {
                if let Some(id) = self.focus {
                    if self.key_input_policy_for(id).raw_select {
                        self.dispatch_key_released(id)?;
                        self.handle_select_activation(id)?;
                    }
                }
                Ok(())
            }
            InputEvent::Back => {
                if let Some(id) = self.focus {
                    match self.key_bindings_for(id).back {
                        KeyBindingAction::Default | KeyBindingAction::Back => {
                            self.handle_back_action()
                        }
                        KeyBindingAction::Activate => self.handle_select_activation(id),
                        KeyBindingAction::Ignore => Ok(()),
                    }
                } else {
                    self.handle_back_action()
                }
            }
            InputEvent::BackPressed => {
                if let Some(id) = self.focus {
                    if self.key_input_policy_for(id).raw_back {
                        self.dispatch_key_pressed(id)?;
                    }
                }
                Ok(())
            }
            InputEvent::BackReleased => {
                if let Some(id) = self.focus {
                    if self.key_input_policy_for(id).raw_back {
                        self.dispatch_key_released(id)?;
                        return self.handle_back_action();
                    }
                }
                Ok(())
            }
            InputEvent::Pointer {
                x,
                y,
                state: PointerState::Pressed,
                ..
            } => self.handle_pointer_pressed(x, y),
            InputEvent::Pointer {
                x,
                y,
                state: PointerState::Released,
                ..
            } => self.handle_pointer_released(x, y),
            InputEvent::Pointer {
                x,
                y,
                state: PointerState::Moved,
                ..
            } => self.handle_pointer_moved(x, y),
            _ => Ok(()),
        }
    }

    pub fn tick_input(&mut self, dt_ms: u32) -> Result<(), GuiError> {
        if self.last_select_id.is_some() {
            self.select_elapsed_ms = self.select_elapsed_ms.saturating_add(dt_ms);
            if self.select_elapsed_ms > self.select_double_window_ms {
                self.last_select_id = None;
                self.select_elapsed_ms = 0;
            }
        }
        if self.last_pointer_id.is_some() {
            self.pointer_elapsed_ms = self.pointer_elapsed_ms.saturating_add(dt_ms);
            if self.pointer_elapsed_ms > self.pointer_double_window_ms {
                self.last_pointer_id = None;
                self.pointer_elapsed_ms = 0;
            }
        }
        self.tick_state_transitions(dt_ms)?;
        self.tick_theme_transition(dt_ms)?;
        self.haptic_sequencer.tick(dt_ms);
        self.tick_rle_animations(dt_ms)?;
        #[cfg(feature = "rich-widgets")]
        if let Some(mut inertia) = self.inertia_scroll {
            if inertia.velocity.abs() < self.scroll_physics.velocity_threshold {
                self.inertia_scroll = None;
                self.maybe_start_scroll_spring_back(inertia.id);
            } else {
                let current = self.scroll_offset(inertia.id).unwrap_or(0);
                let delta = (inertia.velocity * (dt_ms as f32 / 16.0)).round() as i32;
                if delta != 0 {
                    let next = if self.scroll_physics.rubber_band {
                        self.scroll_by_rubber_band(inertia.id, -delta)?
                    } else {
                        let target = current.saturating_sub(delta);
                        self.set_scroll_offset(inertia.id, target)?;
                        self.scroll_offset(inertia.id).unwrap_or(current)
                    };
                    if next != current {
                        self.push_event(UiEvent::Scroll {
                            id: inertia.id,
                            delta: next - current,
                        })?;
                    }
                }
                inertia.velocity *= self
                    .scroll_physics
                    .velocity_decay
                    .powf((dt_ms as f32 / 16.0).max(1.0));
                self.inertia_scroll = Some(inertia);
            }
        }
        #[cfg(feature = "rich-widgets")]
        if let Some(mut back) = self.scroll_spring_back {
            let current = self
                .scroll_offset(back.id)
                .unwrap_or(back.spring.value as i32);
            let value = back.spring.tick(dt_ms);
            let done = back.spring.is_done();
            let next = if done {
                back.spring.target as i32
            } else {
                value.round() as i32
            };
            if next != current {
                self.set_scroll_offset_raw(back.id, next)?;
                self.push_event(UiEvent::Scroll {
                    id: back.id,
                    delta: next - current,
                })?;
            }
            self.scroll_spring_back = if done { None } else { Some(back) };
        }
        #[cfg(feature = "rich-widgets")]
        self.tick_textarea_cursor_blink(dt_ms)?;
        let Some(mut pressed) = self.pressed else {
            return Ok(());
        };
        if !self.effective_visible(pressed.id) || !self.effective_enabled(pressed.id) {
            self.pressed = None;
            return Ok(());
        }
        let timing = self.press_timing_for(pressed.id);
        pressed.elapsed_ms = pressed.elapsed_ms.saturating_add(dt_ms);
        pressed.repeat_elapsed_ms = pressed.repeat_elapsed_ms.saturating_add(dt_ms);
        if !pressed.long_emitted && pressed.elapsed_ms >= timing.long_press_ms {
            let mut events = heapless::Vec::<WidgetEvent, NODES>::new();
            self.dispatch_widget_event(
                pressed.id,
                WidgetEventKind::LongPressed,
                &mut events,
                |_| EventPolicy::Continue,
            )?;
            self.push_event(UiEvent::LongPressed(pressed.id))?;
            self.play_haptic(HapticPattern::LongPress);
            pressed.long_emitted = true;
        }
        if pressed.repeat_elapsed_ms >= timing.repeat_delay_ms
            && self.repeatable_widget(pressed.id)
            && pressed.long_emitted
        {
            let intervals =
                (pressed.repeat_elapsed_ms - timing.repeat_delay_ms) / timing.repeat_interval_ms;
            if intervals > 0 {
                self.dispatch_repeat_activation(pressed.id)?;
                pressed.repeat_elapsed_ms = timing.repeat_delay_ms;
            }
        }
        self.pressed = Some(pressed);
        Ok(())
    }

    pub fn pop_event(&mut self) -> Option<UiEvent> {
        if self.events.is_empty() {
            None
        } else {
            Some(self.events.remove(0))
        }
    }

    pub fn set_event_filter(
        &mut self,
        id: WidgetId,
        filter: UiEventFilter,
    ) -> Result<(), GuiError> {
        self.node(id).ok_or(GuiError::NotFound)?;
        if let Some((_, current)) = self
            .subscriptions
            .iter_mut()
            .find(|(sub_id, _)| *sub_id == id)
        {
            *current = filter;
            return Ok(());
        }
        self.subscriptions
            .push((id, filter))
            .map_err(|_| GuiError::WidgetsFull)
    }

    pub fn event_filter(&self, id: WidgetId) -> Result<UiEventFilter, GuiError> {
        self.node(id).ok_or(GuiError::NotFound)?;
        Ok(self
            .subscriptions
            .iter()
            .find(|(sub_id, _)| *sub_id == id)
            .map(|(_, filter)| *filter)
            .unwrap_or(UiEventFilter::ALL))
    }

    pub fn clear_event_filter(&mut self, id: WidgetId) -> Result<(), GuiError> {
        self.node(id).ok_or(GuiError::NotFound)?;
        if let Some(pos) = self
            .subscriptions
            .iter()
            .position(|(sub_id, _)| *sub_id == id)
        {
            self.subscriptions.remove(pos);
        }
        Ok(())
    }

    pub fn set_dispatch_policy(
        &mut self,
        id: WidgetId,
        policy: WidgetDispatchPolicy,
    ) -> Result<(), GuiError> {
        self.node(id).ok_or(GuiError::NotFound)?;
        if let Some((_, current)) = self
            .dispatch_policies
            .iter_mut()
            .find(|(policy_id, _)| *policy_id == id)
        {
            *current = policy;
            return Ok(());
        }
        self.dispatch_policies
            .push((id, policy))
            .map_err(|_| GuiError::WidgetsFull)
    }

    pub fn dispatch_policy(&self, id: WidgetId) -> Result<Option<WidgetDispatchPolicy>, GuiError> {
        self.node(id).ok_or(GuiError::NotFound)?;
        Ok(self
            .dispatch_policies
            .iter()
            .find(|(policy_id, _)| *policy_id == id)
            .map(|(_, policy)| *policy))
    }

    pub fn clear_dispatch_policy(&mut self, id: WidgetId) -> Result<(), GuiError> {
        self.node(id).ok_or(GuiError::NotFound)?;
        if let Some(pos) = self
            .dispatch_policies
            .iter()
            .position(|(policy_id, _)| *policy_id == id)
        {
            self.dispatch_policies.remove(pos);
        }
        Ok(())
    }

    pub(crate) fn add_widget<S>(
        &mut self,
        rect: impl Into<Rect>,
        kind: WidgetKind<'a>,
        style: S,
    ) -> Result<WidgetId, GuiError>
    where
        S: Into<WidgetStyle>,
    {
        let rect = rect.into();
        let id = WidgetId::new(self.next_id);
        self.next_id = self.next_id.saturating_add(1).max(1);
        let node = WidgetNode::new(id, rect, kind, style);
        self.widgets.push(node).map_err(|_| GuiError::WidgetsFull)?;
        self.dirty.add(rect)?;
        Ok(id)
    }

    pub(crate) fn node(&self, id: WidgetId) -> Option<&WidgetNode<'a>> {
        self.widgets.iter().find(|node| node.id == id)
    }

    pub(crate) fn intrinsic_size(&self, id: WidgetId) -> Option<(u32, u32)> {
        let node = self.node(id)?;
        let style = node.style.resolve(VisualState::Normal);
        let pad_x = style.padding.left.max(0) as u32 + style.padding.right.max(0) as u32;
        let pad_y = style.padding.top.max(0) as u32 + style.padding.bottom.max(0) as u32;
        let border = style.border.width as u32 * 2;
        let text_width = |text: &str| text.chars().count() as u32 * style.font.advance();
        let text_height = style.font.line_height();

        let content = match node.kind {
            WidgetKind::Label(text) => (text_width(text), text_height),
            WidgetKind::Button(text) => (text_width(text).saturating_add(6), text_height),
            #[cfg(feature = "rich-widgets")]
            WidgetKind::Toggle { label, .. } => (text_width(label).saturating_add(12), text_height),
            #[cfg(feature = "rich-widgets")]
            WidgetKind::Checkbox {
                label,
                box_width,
                box_height,
                ..
            } => {
                // The hint has to allow for the box as well as the text, or a design that asks for a wide box
                // is measured as if it were the old eight-pixel one and the widget is laid out too narrow.
                let box_w = if box_width == 0 { 8 } else { box_width as u32 };
                let box_h = if box_height == 0 {
                    8
                } else {
                    box_height as u32
                };
                (
                    text_width(label).saturating_add(box_w + 3),
                    text_height.max(box_h),
                )
            }
            #[cfg(feature = "rich-widgets")]
            WidgetKind::ValueLabel { label, .. } => {
                (text_width(label).saturating_add(16), text_height)
            }
            #[cfg(feature = "rich-widgets")]
            WidgetKind::IconButton { label, .. } => {
                (text_width(label).saturating_add(10), text_height)
            }
            #[cfg(feature = "rich-widgets")]
            WidgetKind::Tabs { labels, .. } => {
                let max = labels.iter().map(|s| text_width(s)).max().unwrap_or(0);
                (
                    max.saturating_mul(labels.len() as u32).saturating_add(4),
                    text_height,
                )
            }
            #[cfg(feature = "rich-widgets")]
            WidgetKind::Dialog { title, body } => {
                let w = text_width(title).max(text_width(body)).saturating_add(8);
                (w, text_height.saturating_mul(3))
            }
            #[cfg(feature = "rich-widgets")]
            WidgetKind::Toast { text, .. } => (
                text_width(text).saturating_add(8),
                text_height.saturating_add(2),
            ),
            #[cfg(feature = "rich-widgets")]
            WidgetKind::Dropdown {
                items, selected, ..
            } => (
                text_width(items.get(selected).copied().unwrap_or("-")).saturating_add(10),
                text_height.saturating_add(2),
            ),
            #[cfg(feature = "rich-widgets")]
            WidgetKind::TextArea {
                text_buf,
                text_len,
                placeholder,
                ..
            } => (
                text_width(if text_len == 0 {
                    placeholder
                } else {
                    textarea_text(&text_buf, text_len)
                })
                .saturating_add(10),
                text_height.saturating_add(4),
            ),
            #[cfg(feature = "rich-widgets")]
            WidgetKind::Keyboard { keys, cols, .. } => {
                let cols = cols.max(1) as u32;
                let rows = (keys.len() as u32).div_ceil(cols).max(1);
                (
                    cols.saturating_mul(style.font.advance().saturating_add(4)),
                    rows.saturating_mul(style.font.line_height().saturating_add(4)),
                )
            }
            #[cfg(feature = "rich-widgets")]
            WidgetKind::List {
                items,
                visible_rows,
                ..
            }
            | WidgetKind::CircularList {
                items,
                visible_rows,
                ..
            } => {
                let max = items.iter().map(|s| text_width(s)).max().unwrap_or(0);
                (
                    max.saturating_add(6),
                    (text_height.saturating_add(2))
                        .saturating_mul(visible_rows as u32)
                        .max(text_height),
                )
            }
            #[cfg(feature = "rich-widgets")]
            WidgetKind::Menu { items, .. } => {
                let max = items.iter().map(|s| text_width(s)).max().unwrap_or(0);
                (
                    max.saturating_add(6),
                    (text_height.saturating_add(2))
                        .saturating_mul(items.len() as u32)
                        .max(text_height),
                )
            }
            #[cfg(feature = "rich-widgets")]
            WidgetKind::RichMenu {
                cells,
                visible_rows,
                ..
            } => {
                let has_subtitles = cells.iter().any(|cell| cell.subtitle.is_some());
                let row_h = if has_subtitles {
                    text_height.saturating_mul(2).saturating_add(2)
                } else {
                    text_height.saturating_add(2)
                };
                let max = cells
                    .iter()
                    .map(|cell| text_width(cell.title))
                    .max()
                    .unwrap_or(0)
                    .saturating_add(10);
                (
                    max,
                    row_h
                        .saturating_mul(visible_rows.max(1) as u32)
                        .max(text_height),
                )
            }
            #[cfg(feature = "rich-widgets")]
            WidgetKind::FeedTimeline {
                items,
                visible_rows,
                expanded,
                ..
            } => {
                let max = items.iter().map(|s| text_width(s)).max().unwrap_or(0);
                let row_h = if expanded {
                    text_height.saturating_mul(2).saturating_add(2)
                } else {
                    text_height.saturating_add(2)
                };
                (
                    max.saturating_add(8),
                    row_h.saturating_mul(visible_rows as u32).max(text_height),
                )
            }
            _ => (node.rect.w.max(1), node.rect.h.max(1)),
        };

        Some((
            content
                .0
                .saturating_add(pad_x)
                .saturating_add(border)
                .max(1),
            content
                .1
                .saturating_add(pad_y)
                .saturating_add(border)
                .max(1),
        ))
    }

    pub(crate) fn node_mut(&mut self, id: WidgetId) -> Option<&mut WidgetNode<'a>> {
        self.widgets.iter_mut().find(|node| node.id == id)
    }

    pub(crate) fn effective_visible(&self, id: WidgetId) -> bool {
        let mut current = Some(id);
        let mut depth = 0;
        while let Some(widget_id) = current {
            if depth >= NODES {
                return false;
            }
            let Some(node) = self.node(widget_id) else {
                return false;
            };
            if node.hidden() {
                return false;
            }
            current = node.parent;
            depth += 1;
        }
        true
    }

    pub(crate) fn inherited_clip(&self, id: WidgetId) -> Option<Rect> {
        let mut clip = self.viewport;
        let mut chain = heapless::Vec::<WidgetId, NODES>::new();
        let mut current = Some(id);
        while let Some(widget_id) = current {
            chain.push(widget_id).ok()?;
            current = self.node(widget_id)?.parent;
        }
        for widget_id in chain.iter().rev().copied() {
            let node = self.node(widget_id)?;
            if widget_id == id || node.clips_children() {
                clip = clip.intersection(self.absolute_rect(widget_id)?);
            }
            if clip.is_empty() {
                return None;
            }
        }
        Some(clip)
    }

    pub(crate) fn effective_enabled(&self, id: WidgetId) -> bool {
        let mut current = Some(id);
        let mut depth = 0;
        while let Some(widget_id) = current {
            if depth >= NODES {
                return false;
            }
            let Some(node) = self.node(widget_id) else {
                return false;
            };
            if node.disabled() {
                return false;
            }
            current = node.parent;
            depth += 1;
        }
        true
    }

    pub(crate) fn effective_focusable(&self, id: WidgetId) -> bool {
        self.node(id).is_some_and(|node| {
            self.node_in_active_group(node)
                && node.focusable()
                && self.effective_visible(id)
                && self.effective_enabled(id)
        })
    }

    pub(crate) fn ensure_focus(&mut self) {
        if self.focus.is_none() {
            self.focus = self
                .widgets
                .iter()
                .find(|node| self.effective_focusable(node.id))
                .map(|n| n.id);
        }
    }

    pub(crate) fn focus_next(&mut self) -> Result<(), GuiError> {
        self.move_focus(1)
    }

    pub(crate) fn focus_prev(&mut self) -> Result<(), GuiError> {
        self.move_focus(-1)
    }

    pub(crate) fn move_focus(&mut self, delta: i8) -> Result<(), GuiError> {
        let focusable = self
            .widgets
            .iter()
            .filter(|node| self.effective_focusable(node.id))
            .count();
        if focusable == 0 {
            return Ok(());
        }

        let current_pos = self
            .widgets
            .iter()
            .filter(|node| self.effective_focusable(node.id))
            .position(|node| Some(node.id) == self.focus)
            .unwrap_or(0);

        let next_pos = if delta >= 0 {
            (current_pos + 1) % focusable
        } else if current_pos == 0 {
            focusable - 1
        } else {
            current_pos - 1
        };

        let next = self
            .widgets
            .iter()
            .filter(|node| self.effective_focusable(node.id))
            .nth(next_pos)
            .map(|node| node.id);
        self.set_focus(next)
    }

    /// Moves focus in a 2D spatial direction (`Up`, `Down`, `Left`, `Right`)
    /// based on candidate bounding box alignment and perpendicular overlap.
    ///
    /// Returns `Ok(true)` if focus moved to a candidate in that direction,
    /// or `Ok(false)` if no candidate was found.
    pub fn move_focus_direction(&mut self, dir: NavDirection) -> Result<bool, GuiError> {
        let current_id = match self.focus {
            Some(id) => id,
            None => {
                if let Some(first) = self.widgets.iter().find(|n| self.effective_focusable(n.id)) {
                    self.set_focus(Some(first.id))?;
                    return Ok(true);
                }
                return Ok(false);
            }
        };

        let origin_node = match self.node(current_id) {
            Some(node) => node,
            None => return Ok(false),
        };
        let origin = origin_node.rect;
        let ox = origin.x + origin.w as i32 / 2;
        let oy = origin.y + origin.h as i32 / 2;

        let mut best_id = None;
        let mut best_score = f32::INFINITY;

        for node in &self.widgets {
            if node.id == current_id || !self.effective_focusable(node.id) {
                continue;
            }
            let cand = node.rect;
            let cx = cand.x + cand.w as i32 / 2;
            let cy = cand.y + cand.h as i32 / 2;

            let (dir_x, dir_y) = match dir {
                NavDirection::Up => (0.0, -1.0),
                NavDirection::Down => (0.0, 1.0),
                NavDirection::Left => (-1.0, 0.0),
                NavDirection::Right => (1.0, 0.0),
            };

            let to_x = (cx - ox) as f32;
            let to_y = (cy - oy) as f32;
            let center_dist = (to_x * to_x + to_y * to_y).sqrt();
            if center_dist <= 0.0 {
                continue;
            }

            let alignment = (to_x * dir_x + to_y * dir_y) / center_dist;
            if alignment <= 0.05 {
                continue;
            }

            let overlap = match dir {
                NavDirection::Up | NavDirection::Down => {
                    let a_min = origin.x;
                    let a_max = origin.right();
                    let b_min = cand.x;
                    let b_max = cand.right();
                    let o = (a_max.min(b_max) - a_min.max(b_min)).max(0);
                    let span = (a_max - a_min).min(b_max - b_min);
                    if span > 0 {
                        (o as f32) / (span as f32)
                    } else {
                        0.0
                    }
                }
                NavDirection::Left | NavDirection::Right => {
                    let a_min = origin.y;
                    let a_max = origin.bottom();
                    let b_min = cand.y;
                    let b_max = cand.bottom();
                    let o = (a_max.min(b_max) - a_min.max(b_min)).max(0);
                    let span = (a_max - a_min).min(b_max - b_min);
                    if span > 0 {
                        (o as f32) / (span as f32)
                    } else {
                        0.0
                    }
                }
            };

            let dx = (cand.x - origin.right())
                .max(origin.x - cand.right())
                .max(0) as f32;
            let dy = (cand.y - origin.bottom())
                .max(origin.y - cand.bottom())
                .max(0) as f32;
            let edge_dist = (dx * dx + dy * dy).sqrt();

            let alignment_penalty = (1.0 - alignment) * edge_dist * 2.0;
            let overlap_bonus = overlap * 15.0;
            let score = edge_dist + alignment_penalty - overlap_bonus;

            if score < best_score {
                best_score = score;
                best_id = Some(node.id);
            }
        }

        if let Some(next_id) = best_id {
            self.set_focus(Some(next_id))?;
            Ok(true)
        } else {
            Ok(false)
        }
    }

    /// Stub for the `rich-widgets`-off build: none of the gated kinds this
    /// handles (List/Menu/Dropdown/Roller/ScrollView/FeedTimeline/Keyboard)
    /// exist, so there's nothing to adjust -- always fall through to the
    /// caller's plain focus_prev()/focus_next().
    #[cfg(not(feature = "rich-widgets"))]
    pub(crate) fn adjust_focused_selection(&mut self, _delta: i8) -> Result<bool, GuiError> {
        Ok(false)
    }

    #[cfg(feature = "rich-widgets")]
    pub(crate) fn adjust_focused_selection(&mut self, delta: i8) -> Result<bool, GuiError> {
        let Some(id) = self.focus else {
            return Ok(false);
        };
        let wrap_navigation = self.menu_contract.wrap_navigation;

        let mut changed_rect = None;
        let mut changed = false;

        if let Some(node) = self.node_mut(id) {
            match node.kind {
                WidgetKind::Menu {
                    items,
                    selected: ref mut current,
                } => {
                    if items.is_empty() {
                        return Ok(true);
                    }
                    changed = bump_index_with_wrap(current, items.len(), delta, wrap_navigation);
                    changed_rect = changed.then_some(node.rect);
                }
                WidgetKind::RichMenu {
                    cells,
                    selected: ref mut current,
                    ref mut offset,
                    visible_rows,
                } => {
                    if cells.is_empty() {
                        return Ok(true);
                    }
                    let mut next = *current;
                    let mut bumped = false;
                    for _ in 0..cells.len() {
                        let stepped =
                            bump_index_with_wrap(&mut next, cells.len(), delta, wrap_navigation);
                        if !stepped {
                            break;
                        }
                        bumped = true;
                        if cells[next].enabled {
                            break;
                        }
                    }
                    changed = bumped && next != *current;
                    if changed {
                        let mut state = ListState::new(next, *offset, visible_rows);
                        state.set_selected(next, cells.len());
                        *current = state.selected;
                        *offset = state.offset;
                        changed_rect = changed.then_some(node.rect);
                    }
                }
                WidgetKind::Dropdown {
                    items,
                    selected: ref mut current,
                    open,
                    ..
                } => {
                    if !open {
                        return Ok(false);
                    }
                    if items.is_empty() {
                        return Ok(true);
                    }
                    changed = bump_index_with_wrap(current, items.len(), delta, wrap_navigation);
                    changed_rect = changed.then_some(node.rect);
                }
                WidgetKind::Roller {
                    items,
                    selected: ref mut current,
                    ..
                } => {
                    if items.is_empty() {
                        return Ok(true);
                    }
                    changed = bump_index_with_wrap(current, items.len(), delta, wrap_navigation);
                    changed_rect = changed.then_some(node.rect);
                }
                // The carousel is the roller's sibling (a wrap-around list of its own) and had no
                // key path at all until it gained this one. It is stepped here rather than in a
                // second place so the arrow keys and a finger drag cannot disagree about it.
                WidgetKind::Carousel {
                    items,
                    selected: ref mut current,
                    ..
                } => {
                    if items.is_empty() {
                        return Ok(true);
                    }
                    changed = bump_index_with_wrap(current, items.len(), delta, wrap_navigation);
                    changed_rect = changed.then_some(node.rect);
                }
                WidgetKind::Keyboard {
                    keys,
                    selected: ref mut current,
                    ..
                } => {
                    if keys.is_empty() {
                        return Ok(true);
                    }
                    changed = bump_index_with_wrap(current, keys.len(), delta, wrap_navigation);
                    changed_rect = changed.then_some(node.rect);
                }
                WidgetKind::List {
                    items,
                    selected: ref mut current,
                    ref mut offset,
                    visible_rows,
                }
                | WidgetKind::CircularList {
                    items,
                    selected: ref mut current,
                    ref mut offset,
                    visible_rows,
                } => {
                    if items.is_empty() {
                        return Ok(true);
                    }
                    let mut state = ListState::new(*current, *offset, visible_rows);
                    let mut next = state.selected;
                    changed = bump_index_with_wrap(&mut next, items.len(), delta, wrap_navigation);
                    if changed {
                        let _ = state.set_selected(next, items.len());
                    }
                    *current = state.selected;
                    *offset = state.offset;
                    changed_rect = changed.then_some(node.rect);
                }
                WidgetKind::FeedTimeline {
                    items,
                    selected: ref mut current,
                    ref mut offset,
                    visible_rows,
                    expanded,
                } => {
                    if items.is_empty() {
                        return Ok(true);
                    }
                    let mut state =
                        FeedTimelineState::new(*current, *offset, visible_rows, expanded);
                    let mut next = state.selected;
                    changed = bump_index_with_wrap(&mut next, items.len(), delta, wrap_navigation);
                    if changed {
                        let _ = state.set_selected(next, items.len());
                    }
                    *current = state.selected;
                    *offset = state.offset;
                    changed_rect = changed.then_some(node.rect);
                }
                WidgetKind::ScrollView {
                    offset_y: ref mut offset,
                    content_h,
                } => {
                    let mut state = ScrollState::new(*offset, content_h);
                    changed = state.scroll_by(delta as i32 * 8);
                    *offset = state.offset_y;
                    changed_rect = changed.then_some(node.rect);
                }
                WidgetKind::AutoComplete {
                    filtered: _,
                    filter_count,
                    selected: ref mut current,
                    expanded,
                    ..
                } => {
                    if !expanded || filter_count == 0 {
                        return Ok(false);
                    }
                    let idx = current.unwrap_or(0);
                    let mut next = idx;
                    changed = bump_index_with_wrap(
                        &mut next,
                        filter_count as usize,
                        delta,
                        wrap_navigation,
                    );
                    *current = Some(next);
                    changed_rect = changed.then_some(node.rect);
                }
                _ => return Ok(false),
            }
        }

        if let Some(rect) = changed_rect {
            self.dirty.add(rect)?;
        }
        if changed {
            self.push_event(UiEvent::ValueChanged(id))?;
        }
        Ok(true)
    }

    /// Stub for the `rich-widgets`-off build: none of the gated kinds this
    /// handles (Slider/Tabs/TextArea) exist, so always fall through to the
    /// caller's plain focus_prev()/focus_next().
    #[cfg(not(feature = "rich-widgets"))]
    pub(crate) fn adjust_focused_scalar(&mut self, _direction: f32) -> Result<bool, GuiError> {
        Ok(false)
    }

    #[cfg(feature = "rich-widgets")]
    pub(crate) fn adjust_focused_scalar(&mut self, direction: f32) -> Result<bool, GuiError> {
        let Some(id) = self.focus else {
            return Ok(false);
        };

        let mut changed_rect = None;
        let mut changed = false;

        if let Some(node) = self.node_mut(id) {
            match node.kind {
                WidgetKind::Slider {
                    value: ref mut current,
                    min,
                    max,
                    ..
                } => {
                    let mut state = SliderState::new(*current, min, max);
                    changed = state.step_by(direction);
                    *current = state.value;
                    changed_rect = changed.then_some(node.rect);
                }
                WidgetKind::Tabs {
                    labels,
                    selected: ref mut current,
                } => {
                    if labels.is_empty() {
                        return Ok(true);
                    }
                    let mut state = TabsState::new(*current);
                    changed = state.bump(labels.len(), if direction >= 0.0 { 1 } else { -1 });
                    *current = state.selected;
                    changed_rect = changed.then_some(node.rect);
                }
                WidgetKind::TextArea {
                    text_buf,
                    text_len,
                    cursor: ref mut current,
                    ..
                } => {
                    let text = textarea_text(&text_buf, text_len);
                    let len = text.chars().count();
                    if direction >= 0.0 {
                        let next = (*current + 1).min(len);
                        changed = next != *current;
                        *current = next;
                    } else {
                        let next = current.saturating_sub(1);
                        changed = next != *current;
                        *current = next;
                    }
                    changed_rect = changed.then_some(node.rect);
                }
                WidgetKind::Dial {
                    value: ref mut current,
                    min,
                    max,
                } => {
                    let mut state = SliderState::new(*current, min, max);
                    changed = state.step_by(direction);
                    *current = state.value;
                    changed_rect = changed.then_some(node.rect);
                }
                _ => return Ok(false),
            }
        }

        if let Some(rect) = changed_rect {
            self.dirty.add(rect)?;
        }
        if changed {
            self.push_event(UiEvent::ValueChanged(id))?;
        }
        Ok(true)
    }

    /// Stub for the `rich-widgets`-off build: none of the gated kinds this
    /// handles (Checkbox/Dropdown/Keyboard/Toggle) exist, so activation for
    /// whatever's focused is just the generic click dispatch already done
    /// by the caller.
    #[cfg(not(feature = "rich-widgets"))]
    pub(crate) fn activate_focused(&mut self, _id: WidgetId) -> Result<bool, GuiError> {
        Ok(false)
    }

    /// Runs the focused widget's activation, and says whether it changed anything.
    ///
    /// The answer is what `dispatch_activation` uses to let go of the focus a pointer press took: a
    /// checkbox that has just been toggled, or a keyboard that has just typed a letter, is done with the
    /// touch and has no business keeping the highlight.
    #[cfg(feature = "rich-widgets")]
    pub(crate) fn activate_focused(&mut self, id: WidgetId) -> Result<bool, GuiError> {
        let mut changed_rect = None;
        let mut changed = false;
        let mut dropdown_state_event = None;
        let select_opens_dropdown = self.menu_contract.select_opens_dropdown;

        if let Some(node) = self.node_mut(id) {
            match node.kind {
                WidgetKind::Toggle { on: ref mut v, .. } => {
                    *v = !*v;
                    changed = true;
                    changed_rect = Some(node.rect);
                }
                WidgetKind::Checkbox {
                    checked: ref mut v, ..
                } => {
                    *v = !*v;
                    changed = true;
                    changed_rect = Some(node.rect);
                }
                WidgetKind::Keyboard {
                    keys,
                    alt_keys,
                    selected,
                    layout,
                    target,
                    ..
                } => {
                    if let Some(ch) = keyboard_char_for_layout(keys, alt_keys, selected, layout) {
                        changed = true;
                        changed_rect = Some(node.rect);
                        if let Some(target) = target {
                            let _ = self.push_event(UiEvent::TextInput { id: target, ch });
                            let _ = self.push_event(UiEvent::ValueChanged(target));
                        }
                    }
                }
                WidgetKind::Dropdown {
                    open: ref mut is_open,
                    ..
                } if select_opens_dropdown => {
                    *is_open = !*is_open;
                    changed = true;
                    changed_rect = Some(node.rect);
                    dropdown_state_event = Some(*is_open);
                }
                _ => {}
            }
        }

        if let Some(open) = dropdown_state_event {
            let mut events = heapless::Vec::<WidgetEvent, NODES>::new();
            self.dispatch_widget_event(
                id,
                if open {
                    WidgetEventKind::Opened
                } else {
                    WidgetEventKind::Closed
                },
                &mut events,
                |_| EventPolicy::Continue,
            )?;
            self.push_event(if open {
                UiEvent::Opened(id)
            } else {
                UiEvent::Closed(id)
            })?;
        }

        if let Some(rect) = changed_rect {
            self.dirty.add(rect)?;
        }
        if changed {
            self.push_event(UiEvent::ValueChanged(id))?;
        }
        Ok(changed)
    }

    pub(crate) fn node_in_active_group(&self, node: &WidgetNode<'_>) -> bool {
        self.active_focus_group
            .is_none_or(|group| node.focus_group == group)
    }

    pub(crate) fn handle_pointer_pressed(&mut self, x: i32, y: i32) -> Result<(), GuiError> {
        let hit = self.pointer_hit(x, y, true);

        if let Some(id) = hit {
            // A keypad is a container of keys: the key under the finger shows the press, so the
            // widget's own pressed/focused look would repaint the whole face for no visible change
            // -- and a key tap has to stay a key-sized repaint on a panel this size.
            //
            // A weather widget is the same shape of control: the two day buttons are its own, and
            // the day changes when the finger lifts. Taking the focus for that would brighten the
            // widget's border white (the focused look) and leave it that way for a tap on one of
            // its buttons, so the widget itself is not activated at all.
            #[cfg(feature = "rich-widgets")]
            let owns_its_buttons = matches!(
                self.node(id).map(|node| node.kind),
                Some(WidgetKind::Keypad(_)) | Some(WidgetKind::YrWeather(_))
            );
            #[cfg(not(feature = "rich-widgets"))]
            let owns_its_buttons = false;
            if !owns_its_buttons {
                self.dispatch_activation(id, true)?;
            }
            self.update_dial_value_at_pointer(id, x, y)?;
            // A slider takes the position it was pressed at, so a tap anywhere on the track moves
            // the grip there and a drag carries on from it.
            #[cfg(feature = "rich-widgets")]
            self.update_slider_value_at_pointer(id, x)?;
            // A keypad marks the key under the finger; the key acts when the finger leaves it.
            #[cfg(feature = "rich-widgets")]
            self.keypad_track(id, x, y)?;
            // A weather widget marks the day button under the finger; the day changes when the
            // finger lifts (see `weather_day_release`).
            #[cfg(feature = "rich-widgets")]
            self.weather_day_track(id, x, y)?;
            self.pressed = Some(PressTracker {
                id,
                start_x: x,
                start_y: y,
                last_x: x,
                last_y: y,
                elapsed_ms: 0,
                long_emitted: false,
                gesture_emitted: false,
                repeat_elapsed_ms: 0,
                scroll_velocity: 0.0,
                drag_accum_y: 0,
                flick_fired: false,
            });
            self.inertia_scroll = None;
            #[cfg(feature = "rich-widgets")]
            {
                self.scroll_spring_back = None;
            }
        }
        Ok(())
    }

    pub(crate) fn handle_pointer_released(&mut self, _x: i32, _y: i32) -> Result<(), GuiError> {
        let mut released_id = None;
        if let Some(pressed) = self.pressed {
            if let Some(scroll_id) = self.scrollable_ancestor(pressed.id) {
                let started_spring_back = self.maybe_start_scroll_spring_back(scroll_id);
                if !started_spring_back
                    && pressed.scroll_velocity.abs() > self.scroll_physics.velocity_threshold
                {
                    self.inertia_scroll = Some(InertiaScroll {
                        id: scroll_id,
                        velocity: pressed.scroll_velocity,
                    });
                }
            }
            // A touch that ended where it began, on a roller's bar, selects that bar (see
            // `select_touched_roller_bar`). No other widget is picked by a touch alone, so this asks once and
            // moves on.
            #[cfg(feature = "rich-widgets")]
            self.select_touched_roller_bar(&pressed)?;
            // The key under the finger when it lifts is the one that acts.
            #[cfg(feature = "rich-widgets")]
            self.keypad_release(pressed.id)?;
            // A tap on one of a weather widget's day buttons shows that day's readings (see
            // `weather_day_release`); like the roller's bars, only a touch that ended where it
            // began counts.
            #[cfg(feature = "rich-widgets")]
            self.weather_day_release(&pressed)?;
            released_id = Some(pressed.id);
        }
        self.pressed = None;
        if let Some(id) = released_id {
            let to = if !self.effective_enabled(id) {
                VisualState::Disabled
            } else if Some(id) == self.focus {
                VisualState::Focused
            } else {
                VisualState::Normal
            };
            self.start_state_transition(id, VisualState::Pressed, to);
            let mut events = heapless::Vec::<WidgetEvent, NODES>::new();
            self.dispatch_widget_event(id, WidgetEventKind::Released, &mut events, |_| {
                EventPolicy::Continue
            })?;
            self.push_event(UiEvent::Released(id))?;
            self.push_event(UiEvent::PointerReleased(id))?;
            let double_pointer = self.last_pointer_id == Some(id)
                && self.pointer_elapsed_ms <= self.pointer_double_window_ms;
            if double_pointer {
                self.dispatch_double_clicked(id)?;
                self.last_pointer_id = None;
                self.pointer_elapsed_ms = 0;
            } else {
                self.last_pointer_id = Some(id);
                self.pointer_elapsed_ms = 0;
            }
        }
        Ok(())
    }

    /// Marks the day button under the finger -- or clears the mark when the finger is on neither.
    ///
    /// The touch belongs to the button, never to the widget: the widget's own border keeps the
    /// design's colour while a finger is on the bar, and the button under the finger trades its ink
    /// outline for a white one so the touch is visible where it landed. The mark follows the finger
    /// across the bar and is cleared when it lifts (see `weather_day_clear`).
    #[cfg(feature = "rich-widgets")]
    fn weather_day_track(&mut self, id: WidgetId, x: i32, y: i32) -> Result<(), GuiError> {
        use crate::widgets::WidgetKind;

        // The node decides whether it is a weather widget with the bar placed, and which half of
        // it the finger is on, exactly as the renderer lays the buttons out.
        let touched = {
            let Some(node) = self.node(id) else {
                return Ok(());
            };
            let WidgetKind::YrWeather(widget) = node.kind else {
                return Ok(());
            };
            if !widget.day_buttons {
                return Ok(());
            }
            let style = node.style.resolve(VisualState::Normal);
            let inner = Block::styled(style).inner(node.rect);
            let font = widget.button_font.unwrap_or(style.font);
            let touched = widget.day_button_at(inner, font, x, y);
            if widget.touched_day() == touched {
                return Ok(());
            }
            touched
        };
        let rect = self.absolute_rect(id);
        let Some(node) = self.node_mut(id) else {
            return Ok(());
        };
        let node_rect = node.rect;
        if let WidgetKind::YrWeather(widget) = &mut node.kind {
            widget.set_touched_day(touched);
        }
        self.dirty.add(rect.unwrap_or(node_rect))?;
        Ok(())
    }

    /// Takes the touch mark off a weather widget's day buttons: the finger has left the bar.
    #[cfg(feature = "rich-widgets")]
    fn weather_day_clear(&mut self, id: WidgetId) -> Result<(), GuiError> {
        use crate::widgets::WidgetKind;

        let rect = self.absolute_rect(id);
        let Some(node) = self.node_mut(id) else {
            return Ok(());
        };
        let node_rect = node.rect;
        let WidgetKind::YrWeather(widget) = &mut node.kind else {
            return Ok(());
        };
        if widget.touched_day().is_none() {
            return Ok(());
        }
        widget.set_touched_day(None);
        self.dirty.add(rect.unwrap_or(node_rect))?;
        Ok(())
    }

    /// A tap on one of a weather widget's day buttons shows that day's readings.
    ///
    /// The widget draws its Day 0/Day 1 pair when the design placed the buttons; a finger that
    /// lifts on one of them moves the face to that day, so every value it draws afterwards reads
    /// from that day. Like the keypad's keys, a tap is a touch that ended where it began: a drag
    /// across the bar (a flick past the 6-pixel gesture threshold) changes nothing.
    #[cfg(feature = "rich-widgets")]
    fn weather_day_release(
        &mut self,
        pressed: &crate::context::types::PressTracker,
    ) -> Result<(), GuiError> {
        use crate::widgets::{WeatherDay, WidgetKind};

        // Whatever the touch turns out to be, the button under it gives up its white outline now
        // that the finger has lifted.
        self.weather_day_clear(pressed.id)?;
        let moved_from_start = (pressed.last_x - pressed.start_x).unsigned_abs()
            + (pressed.last_y - pressed.start_y).unsigned_abs();
        if moved_from_start >= 6 {
            return Ok(());
        }
        let id = pressed.id;
        // The node decides whether it is a weather widget with the bar placed, and which half of
        // it the finger is on; the day it moves to is read out before the node is borrowed again.
        let day = {
            let Some(node) = self.node(id) else {
                return Ok(());
            };
            let WidgetKind::YrWeather(widget) = node.kind else {
                return Ok(());
            };
            if !widget.day_buttons {
                return Ok(());
            }
            let style = node.style.resolve(VisualState::Normal);
            let inner = Block::styled(style).inner(node.rect);
            let font = widget.button_font.unwrap_or(style.font);
            match widget.day_button_at(inner, font, pressed.last_x, pressed.last_y) {
                Some(day) => day,
                None => return Ok(()),
            }
        };
        let rect = self.absolute_rect(id);
        let Some(node) = self.node_mut(id) else {
            return Ok(());
        };
        let node_rect = node.rect;
        if let WidgetKind::YrWeather(widget) = &mut node.kind {
            widget.show_day(day);
        }
        self.start_state_transition(id, VisualState::Normal, VisualState::Normal);
        self.dirty.add(rect.unwrap_or(node_rect))?;
        Ok(())
    }

    pub(crate) fn handle_pointer_moved(&mut self, x: i32, y: i32) -> Result<(), GuiError> {
        let Some(mut pressed) = self.pressed else {
            return Ok(());
        };
        self.update_dial_value_at_pointer(pressed.id, x, y)?;
        // The grip follows the finger for as long as the press lasts: the press captured the
        // widget, so a finger that wanders off the slider still drags it.
        #[cfg(feature = "rich-widgets")]
        self.update_slider_value_at_pointer(pressed.id, x)?;
        // A finger that slides across a keypad takes the key it is over with it.
        #[cfg(feature = "rich-widgets")]
        self.keypad_track(pressed.id, x, y)?;
        // The same goes for a weather widget's day buttons: the touch mark follows the finger,
        // while the day itself still changes only on a tap (see `weather_day_release`).
        #[cfg(feature = "rich-widgets")]
        self.weather_day_track(pressed.id, x, y)?;
        // A weather widget's day buttons change the day only when they are tapped, not when a
        // finger drags across them (see `weather_day_release`).
        #[allow(unused_variables)]
        let dy = y - pressed.last_y;
        pressed.last_x = x;
        pressed.last_y = y;

        // A finger that landed on a selector turns it (see `drag_step_selection`). The answer is
        // remembered rather than recomputed below: it is what decides whether an enclosing
        // ScrollView is allowed to scroll, and the widget under the finger wins.
        #[cfg(feature = "rich-widgets")]
        let dragged = self.drag_step_selection(&mut pressed, dy)?;

        let moved_from_start =
            (x - pressed.start_x).unsigned_abs() + (y - pressed.start_y).unsigned_abs();
        if !pressed.gesture_emitted && moved_from_start >= 6 {
            let mut events = heapless::Vec::<WidgetEvent, NODES>::new();
            self.dispatch_widget_event(pressed.id, WidgetEventKind::Gesture, &mut events, |_| {
                EventPolicy::Continue
            })?;
            self.push_event(UiEvent::Gesture(pressed.id))?;
            pressed.gesture_emitted = true;
        }

        #[cfg(feature = "rich-widgets")]
        let scroll_target = if dragged {
            // The finger was on a selector, so the selector has it.
            None
        } else {
            self.scrollable_ancestor(pressed.id)
        };
        #[cfg(feature = "rich-widgets")]
        if let Some(scroll_id) = scroll_target {
            let current = self.scroll_offset(scroll_id).unwrap_or(0);
            let next = if self.scroll_physics.rubber_band {
                self.scroll_by_rubber_band(scroll_id, -dy)?
            } else {
                let target = current.saturating_sub(dy);
                self.set_scroll_offset(scroll_id, target)?;
                self.scroll_offset(scroll_id).unwrap_or(current)
            };
            if next != current {
                self.push_event(UiEvent::Scroll {
                    id: scroll_id,
                    delta: next - current,
                })?;
                let mut events = heapless::Vec::<WidgetEvent, NODES>::new();
                self.dispatch_widget_event(
                    scroll_id,
                    WidgetEventKind::Scroll {
                        delta: next - current,
                    },
                    &mut events,
                    |_| EventPolicy::Continue,
                )?;
            }
            let blend = self.scroll_physics.drag_velocity_blend;
            pressed.scroll_velocity = pressed.scroll_velocity * (1.0 - blend) + (dy as f32) * blend;
        }
        self.pressed = Some(pressed);
        Ok(())
    }

    /// A touch on one of a roller's bars selects the item drawn on it — `RollerSelection::Touch`.
    ///
    /// Only a *touch* counts: the finger has to end where it began, which the engine already measures as the
    /// same six pixels that make a movement a gesture (`gesture_emitted`). A slide that began on a bar is left
    /// to the view behind it, and to the flick on a roller that was not asked to be picked by touch.
    ///
    /// The bar is the one under the *press*, since the finger stayed within those six pixels, and it is read
    /// through `widgets::roller_row` — the same rect the renderer drew it in, so the bar the finger selects is
    /// the bar it saw. The top bar takes the item above, the bottom bar the item below, and the middle bar
    /// changes nothing because it is the selected item already. `adjust_focused_selection` raises
    /// `ValueChanged` and honours the wrap setting, exactly as the arrow keys and the flick do.
    ///
    /// Returns `true` when the touch moved the selection.
    #[cfg(feature = "rich-widgets")]
    pub(crate) fn select_touched_roller_bar(
        &mut self,
        pressed: &PressTracker,
    ) -> Result<bool, GuiError> {
        if pressed.gesture_emitted {
            return Ok(false);
        }
        let id = pressed.id;
        if self.focus != Some(id) {
            return Ok(false);
        }
        let Some(node) = self.node(id) else {
            return Ok(false);
        };
        if !is_touch_roller(&node.kind) {
            return Ok(false);
        }
        // Resolved at `Normal` on purpose: 0.0.92's focused and pressed looks brighten the outline's colour and
        // never its width, so the inner rect -- the one the bars are drawn in -- does not depend on the state the
        // widget happens to be in when the finger leaves.
        let inner = Block::styled(node.style.resolve(VisualState::Normal)).inner(node.rect);
        let Some(index) = (0..ROLLER_ROWS)
            .find(|index| roller_row(inner, *index).contains(pressed.start_x, pressed.start_y))
        else {
            return Ok(false);
        };
        let delta = match index {
            // Touch the bar above the selected one, get the item above it; the bar below, the item below.
            0 => -1,
            2 => 1,
            // The middle bar *is* the selected item, so touching it changes nothing.
            _ => return Ok(false),
        };
        self.adjust_focused_selection(delta)?;
        Ok(true)
    }

    /// The finger turns the selector it landed on — a flick for the roller, a drag for everything else.
    ///
    /// **A flick** is one item per *gesture*: the first drawn row of travel turns the roller, and the rest of
    /// the gesture is spent, so the wheel lands on an item instead of running past it (asked 2026-10-15:
    /// *"Change the drag behaviour to a 'top-down' flick and a bottom-up flick. The top-down flick must roll
    /// the roller 1 step down. The bottom-up flick must roll the roller 1 step up."*). The travel is still
    /// accumulated across samples, so two half-rows in one gesture are one flick — the panel samples the
    /// finger far more often than a flick takes.
    ///
    /// **A drag** is one item — or one value step — per drawn row of travel, accumulated across samples, which
    /// is what a list of fifty items needs. Every selector but the roller keeps that rule.
    ///
    /// Only the widget the press focused is turned, and a press focuses whatever is focusable under
    /// it (`dispatch_activation`), so this is "the widget the finger is on" without a second
    /// hit-test that could disagree with the one that started the press.
    ///
    /// Returns `true` when the widget owns the movement, so an enclosing `ScrollView` leaves it
    /// alone: a finger that landed on a roller must not also scroll the page behind it.
    #[cfg(feature = "rich-widgets")]
    pub(crate) fn drag_step_selection(
        &mut self,
        pressed: &mut PressTracker,
        dy: i32,
    ) -> Result<bool, GuiError> {
        let id = pressed.id;
        if self.focus != Some(id) {
            return Ok(false);
        }
        let Some(node) = self.node(id) else {
            return Ok(false);
        };
        let selector = is_drag_selector(&node.kind);
        let flick = is_flick_selector(&node.kind);
        let value_selector = matches!(
            node.kind,
            WidgetKind::Spinbox { .. }
                | WidgetKind::NumberPicker { .. }
                | WidgetKind::TimePicker { .. }
        );
        if is_touch_roller(&node.kind) {
            // A roller picked by touch wants none of this: the tap on release selects the bar, and a slide
            // across it belongs to the view behind it, which is what "let the enclosing view have it" means
            // for a control that has no drag of its own (asked 2026-10-15).
            return Ok(false);
        }
        if !selector && !value_selector && !flick {
            return Ok(false);
        }
        let step = ((node.rect.h as i32) / drag_rows(&node.kind)).max(MIN_DRAG_STEP_PX);
        let rect = node.rect;

        pressed.drag_accum_y += dy;

        if flick {
            // One turn, and then the gesture is spent: however much further the finger slides, and whichever
            // way, the wheel stays where it landed. A reversal inside the same gesture therefore does nothing,
            // which is what "one flick, one step" means from the finger's side — another turn is another flick.
            if pressed.flick_fired || pressed.drag_accum_y.abs() < step {
                // Nothing to turn yet, and the widget still owns the movement, or a short flick inside a
                // selector would leak to the view behind it.
                return Ok(true);
            }
            pressed.flick_fired = true;
            self.adjust_focused_selection(pressed.drag_accum_y.signum() as i8)?;
            return Ok(true);
        }

        let raw = pressed.drag_accum_y / step;
        if raw == 0 {
            // Half a row is half a row: nothing moves yet, but the widget still owns the movement,
            // or a short drag inside it would leak to the view behind it.
            return Ok(true);
        }
        let steps = raw.clamp(-MAX_DRAG_STEPS_PER_SAMPLE, MAX_DRAG_STEPS_PER_SAMPLE) as i8;
        pressed.drag_accum_y -= i32::from(steps) * step;

        if selector {
            // One call per item, not one call with a bigger number: `adjust_focused_selection` — like
            // the arrow keys it serves — steps by a *single* item and only reads the sign of the
            // delta. Spending the travel one item at a time is also what keeps a rich menu from
            // skipping over its disabled cells.
            for _ in 0..steps.unsigned_abs() {
                self.adjust_focused_selection(steps.signum())?;
            }
        } else {
            // Read before the node is borrowed mutably: the borrowing rule is not a detail worth a
            // second copy of the setting.
            let wrap = self.menu_contract.wrap_navigation;
            if let Some(node) = self.node_mut(id) {
                if drag_step_value(&mut node.kind, steps, wrap) == Some(true) {
                    self.dirty.add(rect)?;
                    self.push_event(UiEvent::ValueChanged(id))?;
                }
            }
        }
        Ok(true)
    }

    pub(crate) fn dispatch_activation(
        &mut self,
        id: WidgetId,
        is_pointer: bool,
    ) -> Result<(), GuiError> {
        let is_autocomplete = matches!(
            self.node(id).map(|n| &n.kind),
            Some(WidgetKind::AutoComplete { .. })
        );
        if is_autocomplete {
            self.autocomplete_confirm_selection(id)?;
            return Ok(());
        }

        let mut events = heapless::Vec::<WidgetEvent, NODES>::new();
        self.dispatch_widget_event(id, WidgetEventKind::Pressed, &mut events, |_| {
            EventPolicy::Continue
        })?;
        if self.effective_focusable(id) {
            self.set_focus(Some(id))?;
        }
        self.push_event(UiEvent::Pressed(id))?;
        if is_pointer {
            self.push_event(UiEvent::PointerPressed(id))?;
        }
        let from = if Some(id) == self.focus {
            VisualState::Focused
        } else {
            VisualState::Normal
        };
        self.start_state_transition(id, from, VisualState::Pressed);

        // An activation that changed the widget hands the focus back: a toggle that has just been thrown,
        // or a keyboard key that has just been typed, is done with the finger -- and the widget's own
        // colours are what should stay on screen, not a highlight (asked 2026-10-14: *"when the widget's
        // action was performed, that widget should automatically lose focus"*). A tap that changed nothing
        // -- a roller, a list, a text area -- keeps it, which is what keeps a caret visible.
        let acted = self.activate_focused(id)?;
        if is_pointer && acted {
            self.set_focus(None)?;
        }
        self.dispatch_widget_event(id, WidgetEventKind::Clicked, &mut events, |_| {
            EventPolicy::Continue
        })?;
        self.push_event(UiEvent::Clicked(id))?;
        self.play_haptic(HapticPattern::Click);
        self.push_event(UiEvent::Activate(id))?;
        Ok(())
    }

    pub(crate) fn dispatch_repeat_activation(&mut self, id: WidgetId) -> Result<(), GuiError> {
        let mut events = heapless::Vec::<WidgetEvent, NODES>::new();
        self.dispatch_widget_event(id, WidgetEventKind::Clicked, &mut events, |_| {
            EventPolicy::Continue
        })?;
        self.push_event(UiEvent::Clicked(id))?;
        self.play_haptic(HapticPattern::Click);
        self.push_event(UiEvent::Activate(id))
    }

    pub(crate) fn dispatch_double_clicked(&mut self, id: WidgetId) -> Result<(), GuiError> {
        let mut events = heapless::Vec::<WidgetEvent, NODES>::new();
        self.dispatch_widget_event(id, WidgetEventKind::DoubleClicked, &mut events, |_| {
            EventPolicy::Continue
        })?;
        self.push_event(UiEvent::DoubleClicked(id))?;
        self.play_haptic(HapticPattern::DoubleClick);
        Ok(())
    }

    pub(crate) fn dispatch_key_pressed(&mut self, id: WidgetId) -> Result<(), GuiError> {
        let mut events = heapless::Vec::<WidgetEvent, NODES>::new();
        self.dispatch_widget_event(id, WidgetEventKind::Pressed, &mut events, |_| {
            EventPolicy::Continue
        })?;
        self.push_event(UiEvent::Pressed(id))
    }

    pub(crate) fn dispatch_key_released(&mut self, id: WidgetId) -> Result<(), GuiError> {
        let mut events = heapless::Vec::<WidgetEvent, NODES>::new();
        self.dispatch_widget_event(id, WidgetEventKind::Released, &mut events, |_| {
            EventPolicy::Continue
        })?;
        self.push_event(UiEvent::Released(id))
    }

    pub(crate) fn repeatable_widget(&self, id: WidgetId) -> bool {
        self.node(id).is_some_and(|node| {
            #[cfg(feature = "rich-widgets")]
            if matches!(node.kind, WidgetKind::IconButton { .. }) {
                return true;
            }
            matches!(node.kind, WidgetKind::Button(_))
        })
    }

    pub(crate) fn pointer_hit(&self, x: i32, y: i32, clickable_only: bool) -> Option<WidgetId> {
        self.widgets
            .iter()
            .rev()
            .find(|node| {
                (!clickable_only || node.clickable())
                    && self.effective_visible(node.id)
                    && self.effective_enabled(node.id)
                    && self
                        .absolute_rect(node.id)
                        .is_some_and(|rect| rect.contains(x, y))
            })
            .map(|node| node.id)
    }

    pub(crate) fn scrollable_ancestor(&self, id: WidgetId) -> Option<WidgetId> {
        let mut current = Some(id);
        let mut depth = 0usize;
        while let Some(widget_id) = current {
            if depth >= NODES {
                return None;
            }
            let node = self.node(widget_id)?;
            if node.scrollable() {
                return Some(widget_id);
            }
            current = node.parent;
            depth += 1;
        }
        None
    }

    /// If `id`'s `ScrollView` is overscrolled and `scroll_physics.rubber_band`
    /// is enabled, starts a spring-back animation to the nearest boundary
    /// (see `crate::motion::SpringAnimator::rubber_band_snap_back`) and
    /// returns `true`. Otherwise leaves any existing scroll state alone and
    /// returns `false`.
    #[cfg(feature = "rich-widgets")]
    pub(crate) fn maybe_start_scroll_spring_back(&mut self, id: WidgetId) -> bool {
        if !self.scroll_physics.rubber_band {
            return false;
        }
        let Some(node) = self.node(id) else {
            return false;
        };
        let WidgetKind::ScrollView {
            offset_y,
            content_h,
        } = node.kind
        else {
            return false;
        };
        let state = ScrollState::new(offset_y, content_h);
        if !state.is_overscrolled() {
            return false;
        }
        self.scroll_spring_back = Some(ScrollSpringBack {
            id,
            spring: crate::motion::SpringAnimator::rubber_band_snap_back(
                offset_y as f32,
                state.nearest_bound() as f32,
            ),
        });
        true
    }

    /// Stub for the `rich-widgets`-off build: ScrollView doesn't exist, so
    /// nothing is ever overscrolled.
    #[cfg(not(feature = "rich-widgets"))]
    pub(crate) fn maybe_start_scroll_spring_back(&mut self, _id: WidgetId) -> bool {
        false
    }

    pub(crate) fn mark_focus_pair(
        &mut self,
        old: Option<WidgetId>,
        new: Option<WidgetId>,
    ) -> Result<(), GuiError> {
        if let Some(id) = old {
            if let Some(rect) = self.absolute_rect(id) {
                self.dirty.add(rect)?;
            }
        }
        if let Some(id) = new {
            if let Some(rect) = self.absolute_rect(id) {
                self.dirty.add(rect)?;
            }
        }
        Ok(())
    }

    pub(crate) fn start_focus_transitions(&mut self, old: Option<WidgetId>, new: Option<WidgetId>) {
        if self.state_transition_ms == 0 {
            return;
        }
        if let Some(id) = old {
            self.start_state_transition(id, VisualState::Focused, VisualState::Normal);
        }
        if let Some(id) = new {
            self.start_state_transition(id, VisualState::Normal, VisualState::Focused);
        }
    }

    pub(crate) fn start_state_transition(
        &mut self,
        id: WidgetId,
        from: VisualState,
        to: VisualState,
    ) {
        if self.state_transition_ms == 0 || from == to {
            return;
        }
        if let Some(entry) = self
            .state_transitions
            .iter_mut()
            .find(|entry| entry.id == id)
        {
            *entry = StateTransition {
                id,
                from,
                to,
                elapsed_ms: 0,
            };
            return;
        }
        if self.state_transitions.len() == self.state_transitions.capacity() {
            self.state_transitions.remove(0);
        }
        let _ = self.state_transitions.push(StateTransition {
            id,
            from,
            to,
            elapsed_ms: 0,
        });
    }

    pub(crate) fn tick_state_transitions(&mut self, dt_ms: u32) -> Result<(), GuiError> {
        if self.state_transitions.is_empty() || self.state_transition_ms == 0 {
            return Ok(());
        }
        let mut i = 0usize;
        let mut completed_pressed = heapless::Vec::<WidgetId, NODES>::new();
        while i < self.state_transitions.len() {
            let mut remove = false;
            let id;
            let to;
            {
                let entry = &mut self.state_transitions[i];
                entry.elapsed_ms = entry.elapsed_ms.saturating_add(dt_ms);
                if entry.elapsed_ms >= self.state_transition_ms {
                    remove = true;
                }
                id = entry.id;
                to = entry.to;
            }
            if let Some(rect) = self.absolute_rect(id) {
                self.dirty.add(rect)?;
            }
            if remove {
                if to == VisualState::Pressed {
                    let _ = completed_pressed.push(id);
                }
                self.state_transitions.remove(i);
            } else {
                i += 1;
            }
        }
        for id in completed_pressed {
            // Pointer-held presses keep visual pressed state until release.
            if self.pressed.is_some_and(|pressed| pressed.id == id) {
                continue;
            }
            let to = self.resting_visual_state(id);
            self.start_state_transition(id, VisualState::Pressed, to);
        }
        Ok(())
    }

    pub(crate) fn state_transition_progress(
        &self,
        id: WidgetId,
    ) -> Option<(VisualState, VisualState, f32)> {
        let duration = self.state_transition_ms.max(1);
        self.state_transitions
            .iter()
            .find(|entry| entry.id == id)
            .map(|entry| {
                let t = (entry.elapsed_ms as f32 / duration as f32).clamp(0.0, 1.0);
                (entry.from, entry.to, t)
            })
    }

    /// Stub for the `rich-widgets`-off build: TextArea doesn't exist, so
    /// there's no cursor blink state to update.
    #[cfg(not(feature = "rich-widgets"))]
    pub(crate) fn set_textarea_cursor_visible(&mut self, _id: Option<WidgetId>, _visible: bool) {}

    #[cfg(feature = "rich-widgets")]
    pub(crate) fn set_textarea_cursor_visible(&mut self, id: Option<WidgetId>, visible: bool) {
        let Some(id) = id else {
            return;
        };
        let Some(rect) = self.absolute_rect(id) else {
            return;
        };
        let Some(node) = self.node_mut(id) else {
            return;
        };
        if let WidgetKind::TextArea {
            cursor_visible: ref mut current,
            ..
        } = node.kind
        {
            *current = visible;
            let _ = self.dirty.add(rect);
        }
    }

    pub(crate) fn tick_theme_transition(&mut self, dt_ms: u32) -> Result<(), GuiError> {
        if let (Some(from), Some(to)) = (self.theme_transition_from, self.theme_transition_to) {
            let elapsed = self.theme_transition_elapsed_ms.saturating_add(dt_ms);
            self.theme_transition_elapsed_ms = elapsed;
            if elapsed >= self.theme_transition_duration_ms {
                self.theme = to;
                self.theme_transition_from = None;
                self.theme_transition_to = None;
            } else {
                let t = elapsed as f32 / self.theme_transition_duration_ms as f32;
                self.theme = crate::style::lerp_theme(from, to, t);
            }
            self.dirty.mark_all(self.viewport)?;
        }
        Ok(())
    }

    #[cfg(feature = "rich-widgets")]
    pub(crate) fn tick_textarea_cursor_blink(&mut self, dt_ms: u32) -> Result<(), GuiError> {
        let Some(id) = self.focus else {
            return Ok(());
        };
        let is_textarea = matches!(
            self.node(id).map(|n| n.kind),
            Some(WidgetKind::TextArea { .. })
        );
        if !is_textarea {
            return Ok(());
        }
        self.textarea_cursor_blink_elapsed_ms =
            self.textarea_cursor_blink_elapsed_ms.saturating_add(dt_ms);
        if self.textarea_cursor_blink_elapsed_ms < self.textarea_cursor_blink_ms {
            return Ok(());
        }
        self.textarea_cursor_blink_elapsed_ms = 0;
        let rect = self.absolute_rect(id).ok_or(GuiError::NotFound)?;
        let node = self.node_mut(id).ok_or(GuiError::NotFound)?;
        if let WidgetKind::TextArea {
            cursor_visible: ref mut visible,
            ..
        } = node.kind
        {
            *visible = !*visible;
            self.dirty.add(rect)?;
        }
        Ok(())
    }

    pub(crate) fn push_event(&mut self, event: UiEvent) -> Result<(), GuiError> {
        if self.should_emit_event(event)? {
            self.events.push(event).map_err(|_| GuiError::EventsFull)?;
        }
        Ok(())
    }

    pub(crate) fn should_emit_event(&self, event: UiEvent) -> Result<bool, GuiError> {
        let Some(target) = event.target() else {
            return Ok(true);
        };
        let filter = self.event_filter(target)?;
        Ok(filter.contains(event.filter()))
    }

    #[cfg(feature = "rich-widgets")]
    pub(crate) fn stop_due_to_builtin_widget_behavior(&self, event: WidgetEvent) -> bool {
        if event.phase != EventPhase::Capture || event.current == event.target {
            return false;
        }
        let is_pointer_kind = matches!(
            event.kind,
            WidgetEventKind::Pressed | WidgetEventKind::Released | WidgetEventKind::Clicked
        );
        is_pointer_kind
            && self
                .node(event.current)
                .is_some_and(|node| matches!(node.kind, WidgetKind::ScrollView { .. }))
    }

    /// Stub for the `rich-widgets`-off build: ScrollView doesn't exist, so
    /// no event ever needs stopping for this reason.
    #[cfg(not(feature = "rich-widgets"))]
    pub(crate) fn stop_due_to_builtin_widget_behavior(&self, _event: WidgetEvent) -> bool {
        false
    }

    pub(crate) fn stop_due_to_registered_policy(&self, event: WidgetEvent) -> bool {
        self.dispatch_policies
            .iter()
            .find(|(id, _)| *id == event.current)
            .is_some_and(|(_, policy)| policy.stop && policy.allows(event.kind, event.phase))
    }

    pub(crate) fn resting_visual_state(&self, id: WidgetId) -> VisualState {
        if !self.effective_enabled(id) {
            VisualState::Disabled
        } else if Some(id) == self.focus {
            VisualState::Focused
        } else {
            VisualState::Normal
        }
    }

    pub(crate) fn current_visual_state(&self, id: WidgetId) -> VisualState {
        if self.pressed.is_some_and(|pressed| pressed.id == id) {
            VisualState::Pressed
        } else {
            self.resting_visual_state(id)
        }
    }

    pub(crate) fn press_timing_for(&self, id: WidgetId) -> PressTiming {
        self.widget_press_timings
            .iter()
            .find(|(timing_id, _)| *timing_id == id)
            .map(|(_, timing)| *timing)
            .unwrap_or(PressTiming {
                long_press_ms: self.long_press_ms,
                repeat_delay_ms: self.press_repeat_delay_ms,
                repeat_interval_ms: self.press_repeat_interval_ms,
            })
    }

    pub(crate) fn key_input_policy_for(&self, id: WidgetId) -> WidgetKeyInputPolicy {
        self.widget_key_policies
            .iter()
            .find(|(policy_id, _)| *policy_id == id)
            .map(|(_, policy)| *policy)
            .unwrap_or_default()
    }

    pub(crate) fn key_bindings_for(&self, id: WidgetId) -> WidgetKeyBindings {
        self.widget_key_bindings
            .iter()
            .find(|(binding_id, _)| *binding_id == id)
            .map(|(_, bindings)| *bindings)
            .unwrap_or_default()
    }

    pub(crate) fn handle_select_activation(&mut self, id: WidgetId) -> Result<(), GuiError> {
        #[cfg(feature = "rich-widgets")]
        if let Some(node) = self.node(id) {
            if self.menu_contract.select_toggles_feed_expanded
                && matches!(node.kind, WidgetKind::FeedTimeline { .. })
            {
                let expanded = if let WidgetKind::FeedTimeline { expanded, .. } = node.kind {
                    expanded
                } else {
                    false
                };
                self.set_feed_expanded(id, !expanded)?;
                self.push_event(UiEvent::ValueChanged(id))?;
            }
        }
        let double_select = self.last_select_id == Some(id)
            && self.select_elapsed_ms <= self.select_double_window_ms;
        self.dispatch_activation(id, false)?;
        if double_select {
            self.dispatch_double_clicked(id)?;
            self.last_select_id = None;
            self.select_elapsed_ms = 0;
        } else {
            self.last_select_id = Some(id);
            self.select_elapsed_ms = 0;
        }
        Ok(())
    }

    pub(crate) fn handle_back_action(&mut self) -> Result<(), GuiError> {
        #[cfg(feature = "rich-widgets")]
        if let Some(id) = self.focus {
            if matches!(
                self.node(id).map(|n| n.kind),
                Some(WidgetKind::TextArea { .. })
            ) {
                self.textarea_backspace(id)?;
                return Ok(());
            }
            if matches!(
                self.node(id).map(|n| n.kind),
                Some(WidgetKind::AutoComplete { .. })
            ) {
                let expanded = if let Some(WidgetKind::AutoComplete { expanded, .. }) =
                    self.node(id).map(|n| n.kind)
                {
                    expanded
                } else {
                    false
                };
                if expanded {
                    let has_chars = if let Some(WidgetKind::AutoComplete { text_len, .. }) =
                        self.node(id).map(|n| n.kind)
                    {
                        text_len > 0
                    } else {
                        false
                    };
                    if has_chars {
                        self.delete_autocomplete_char(id)?;
                    } else {
                        let rect = self.absolute_rect(id).ok_or(GuiError::NotFound)?;
                        let node = self.node_mut(id).ok_or(GuiError::NotFound)?;
                        if let WidgetKind::AutoComplete { expanded, .. } = &mut node.kind {
                            *expanded = false;
                        }
                        self.dirty.add(rect)?;
                    }
                    return Ok(());
                }
            }
            if matches!(
                self.node(id).map(|n| n.kind),
                Some(WidgetKind::Dropdown { open: true, .. })
            ) && self.menu_contract.back_closes_dropdown
            {
                self.set_dropdown_open(id, false)?;
                return Ok(());
            }
            if matches!(
                self.node(id).map(|n| n.kind),
                Some(WidgetKind::NotificationActionSheet { open: true, .. })
            ) && self.menu_contract.back_closes_notification_sheet
            {
                self.set_notification_sheet_open(id, false)?;
                return Ok(());
            }
        }
        self.push_event(UiEvent::Back)
    }

    /// Remembers the key a finger landed on and paints it pressed.
    ///
    /// A keypad acts on *release* over the key the finger is on, which is what a phone keypad does
    /// and what lets a finger slide off a key to cancel it: the press only marks the key.
    #[cfg(feature = "rich-widgets")]
    pub(crate) fn keypad_track(&mut self, id: WidgetId, x: i32, y: i32) -> Result<(), GuiError> {
        let rect = self.absolute_rect(id).ok_or(GuiError::NotFound)?;
        let node = self.node_mut(id).ok_or(GuiError::NotFound)?;
        // The face the keypad is drawn in: the geometry is measured from it, so the key a finger
        // presses is the key whose legend it read.
        let font = node.style.resolve(VisualState::Normal).font;
        let WidgetKind::Keypad(ref mut pad) = node.kind else {
            return Ok(());
        };
        let next = pad
            .key_index_at(rect, x, y, font)
            .map_or(-1i16, |index| index as i16);
        let previous = pad.pressed;
        pad.pressed = next;
        if next == previous {
            return Ok(());
        }
        let pad = *pad;
        for index in [previous, next] {
            if index >= 0 {
                if let Some(cell) = pad.key_rect_at(rect, index as usize, font) {
                    self.dirty.add(cell)?;
                }
            }
        }
        Ok(())
    }

    /// Applies the key the finger came off, and clears the press.
    ///
    /// The damage is the key itself plus the entry box: typing changes one character, and a mode or
    /// a Shift changes every legend -- which is the only case that damages the whole face.
    #[cfg(feature = "rich-widgets")]
    pub(crate) fn keypad_release(&mut self, id: WidgetId) -> Result<(), GuiError> {
        let rect = self.absolute_rect(id).ok_or(GuiError::NotFound)?;
        let node = self.node_mut(id).ok_or(GuiError::NotFound)?;
        let font = node.style.resolve(VisualState::Normal).font;
        let WidgetKind::Keypad(ref mut pad) = node.kind else {
            return Ok(());
        };
        let index = pad.pressed;
        pad.pressed = -1;
        let Some(key) = (index >= 0)
            .then(|| pad.key_for_index(index as usize))
            .flatten()
        else {
            return Ok(());
        };
        let mut entered = false;
        let relayout = match key {
            // `legend` is what the key shows, so Shift's capitals are what gets typed -- the key
            // itself is always the lower-case one, like a phone keypad. Typing is also what spends a
            // one-shot capital: one tap shifts one letter, and a locked shift survives it (2026-11-02).
            KeypadKey::Char(_) => {
                let pending = pad.shift && !pad.shift_locked();
                if let Some(ch) = pad.legend(key) {
                    pad.push(ch);
                }
                pad.consume_shift();
                // The spent one-shot turns every letter key back to lower case, so the whole face
                // has to be redrawn -- the key under the finger and the entry box alone would leave
                // the other letters wearing the old capitals.
                pending
            }
            KeypadKey::Space => {
                let pending = pad.shift && !pad.shift_locked();
                pad.push(' ');
                pad.consume_shift();
                pending
            }
            KeypadKey::Backspace => {
                pad.backspace();
                false
            }
            KeypadKey::Left => {
                pad.cursor_left();
                false
            }
            KeypadKey::Right => {
                pad.cursor_right();
                false
            }
            KeypadKey::Clear => {
                pad.clear();
                false
            }
            KeypadKey::Shift => {
                pad.press_shift();
                true
            }
            KeypadKey::CapsLock => {
                pad.press_caps();
                true
            }
            KeypadKey::Mode => {
                pad.cycle_mode();
                true
            }
            KeypadKey::Enter => {
                pad.submit();
                entered = true;
                false
            }
        };
        let pad = *pad;
        if relayout {
            // Every key's legend or the whole grid changed.
            self.dirty.add(rect)?;
        } else {
            if let Some(cell) = pad.key_rect_at(rect, index as usize, font) {
                self.dirty.add(cell)?;
            }
            self.dirty.add(pad.entry_rect(rect, font))?;
        }
        if entered {
            self.push_event(UiEvent::Submitted(id))?;
        }
        Ok(())
    }

    pub(crate) fn update_dial_value_at_pointer(
        &mut self,
        id: WidgetId,
        x: i32,
        y: i32,
    ) -> Result<(), GuiError> {
        let rect = self.absolute_rect(id).ok_or(GuiError::NotFound)?;
        let node = self.node_mut(id).ok_or(GuiError::NotFound)?;
        if let WidgetKind::Dial { value, min, max } = &mut node.kind {
            let cx = rect.x + rect.w as i32 / 2;
            let cy = rect.y + rect.h as i32 / 2;
            let dx = (x - cx) as f32;
            let dy = (y - cy) as f32;
            if dx != 0.0 || dy != 0.0 {
                #[cfg(not(feature = "std"))]
                use crate::math::F32Ext as _;

                let angle_rad = dy.atan2(dx);
                let mut angle_norm = angle_rad + core::f32::consts::PI;
                if angle_norm < 0.0 {
                    angle_norm += 2.0 * core::f32::consts::PI;
                }
                let progress = (angle_norm / (2.0 * core::f32::consts::PI)).clamp(0.0, 1.0);
                let next_val = *min + progress * (*max - *min);
                if (*value - next_val).abs() > 0.001 {
                    *value = next_val;
                    self.dirty.add(rect)?;
                    self.push_event(UiEvent::ValueChanged(id))?;
                }
            }
        }
        Ok(())
    }

    /// A finger on a slider sets it, and keeps setting it while the finger moves.
    ///
    /// The geometry is the renderer's own ([`crate::widgets::slider_value_at_x`]), so the pixel a
    /// finger presses is the pixel the grip is drawn at. A press on the track jumps the grip there
    /// before the drag starts, which is what a slider does everywhere else -- and the release keeps
    /// the value, because a slider's value is the position the finger left it in.
    ///
    /// Reported 2026-10-17: the grip did not drag at all. The value could only be moved by the
    /// arrow keys (`adjust_focused_scalar`) and by `set_slider_value`, so a finger on the panel
    /// pressed the grip and nothing followed it.
    #[cfg(feature = "rich-widgets")]
    pub(crate) fn update_slider_value_at_pointer(
        &mut self,
        id: WidgetId,
        x: i32,
    ) -> Result<(), GuiError> {
        let rect = self.absolute_rect(id).ok_or(GuiError::NotFound)?;
        let node = self.node_mut(id).ok_or(GuiError::NotFound)?;
        // The resolved normal style is what the geometry is built from: the border width and the
        // padding are the block's, not the visual state's.
        let style = node.style.resolve(VisualState::Normal);
        let WidgetKind::Slider {
            value,
            min,
            max,
            knob_w,
        } = &mut node.kind
        else {
            return Ok(());
        };
        let next = crate::widgets::slider_value_at_x(rect, style, *min, *max, *knob_w, x);
        if (*value - next).abs() > 0.001 {
            *value = next;
            self.dirty.add(rect)?;
            self.push_event(UiEvent::ValueChanged(id))?;
        }
        Ok(())
    }

    pub(crate) fn tick_rle_animations(&mut self, dt_ms: u32) -> Result<(), GuiError> {
        let mut dirty_rects = heapless::Vec::<Rect, NODES>::new();
        for node in self.widgets.iter_mut() {
            if let WidgetKind::RlePlayer {
                total_frames,
                ref mut current_frame,
                ref mut elapsed_ms,
                frame_duration_ms,
                ..
            } = node.kind
            {
                if total_frames > 1 && frame_duration_ms > 0 {
                    *elapsed_ms = elapsed_ms.saturating_add(dt_ms);
                    if *elapsed_ms >= frame_duration_ms {
                        let frames_to_advance = *elapsed_ms / frame_duration_ms;
                        *elapsed_ms %= frame_duration_ms;
                        *current_frame =
                            (*current_frame + frames_to_advance as usize) % total_frames;
                        let _ = dirty_rects.push(node.rect);
                    }
                }
            }
        }
        for rect in dirty_rects {
            self.dirty.add(rect)?;
        }
        Ok(())
    }
}

/// How far a finger must travel to move a selector by one step, at least.
///
/// A roller draws its rows across the whole widget, so one row is a third of its height — which is
/// only a few pixels for a short one (the sim's fixture roller is 18 px tall). The floor is what
/// keeps a small widget from stepping on every touch sample.
#[cfg(feature = "rich-widgets")]
const MIN_DRAG_STEP_PX: i32 = 12;

/// The most items one touch sample may move.
///
/// A finger is sampled about sixteen times a second on the ESP touch loop, but a slow frame can
/// still leave a long gap between two samples; without a ceiling, the catch-up travel would land as
/// a jump several items long instead of a turn.
#[cfg(feature = "rich-widgets")]
const MAX_DRAG_STEPS_PER_SAMPLE: i32 = 8;

/// How many rows a widget draws — the divisor that turns its height into a drag step.
///
/// The list-like widgets know their own row count (`visible_rows`); everything else that shows a
/// single selected line is treated like the roller, and the roller's own number comes from
/// `ROLLER_ROWS` so the renderer and the drag cannot drift apart.
#[cfg(feature = "rich-widgets")]
fn drag_rows(kind: &WidgetKind<'_>) -> i32 {
    let rows = match kind {
        WidgetKind::Roller { .. } => ROLLER_ROWS,
        WidgetKind::List { visible_rows, .. }
        | WidgetKind::CircularList { visible_rows, .. }
        | WidgetKind::RichMenu { visible_rows, .. }
        | WidgetKind::FeedTimeline { visible_rows, .. } => (*visible_rows).max(1) as u32,
        _ => ROLLER_ROWS,
    };
    rows.max(1) as i32
}

/// True for the kinds a finger drag turns.
///
/// This is `adjust_focused_selection`'s set — the widgets the Up/Down keys already step — and the
/// carousel, which that function steps too (it used to have no key path at all), so one rule covers
/// the keys and the finger alike. Three of the kinds that function handles are left out on purpose:
///
/// * the `Roller` is not turned by a drag at all. In `RollerSelection::Flick` it is turned by a flick
///   (see `is_flick_selector`), and in `RollerSelection::Touch` by a touch on one of its bars — never
///   by how far the finger slid;
/// * the `ScrollView` scrolls *itself*; that is what the drag defers to when nothing else claims
///   the movement, and it is not a selection to turn;
/// * the `AutoComplete` cannot be reached at all. A press on it runs
///   `autocomplete_confirm_selection` and **returns** (`dispatch_activation`) — which collapses the
///   list and leaves the focus where it was — so by the time a finger moves, there is nothing
///   expanded to step and no focused widget to step it.
#[cfg(feature = "rich-widgets")]
fn is_drag_selector(kind: &WidgetKind<'_>) -> bool {
    matches!(
        kind,
        WidgetKind::Menu { .. }
            | WidgetKind::RichMenu { .. }
            | WidgetKind::Dropdown { .. }
            | WidgetKind::Carousel { .. }
            | WidgetKind::Keyboard { .. }
            | WidgetKind::List { .. }
            | WidgetKind::CircularList { .. }
            | WidgetKind::FeedTimeline { .. }
    )
}

/// True for the roller a *flick* turns.
///
/// The roller is the one control whose whole job is to land on an item, so its gesture is a flick by default:
/// the first drawn row of travel turns it one item and the rest of the gesture is spent. A roller whose design
/// asked for `RollerSelection::Touch` is not in this set — it is picked by touching a bar, and a slide across
/// it belongs to whatever view is behind it (`select_touched_roller_bar`). Everything else a finger can turn
/// follows the finger row by row, which is what a list of fifty items needs — one flick per item would be
/// fifty flicks to reach the end. See `GuiContext::drag_step_selection` for both rules.
#[cfg(feature = "rich-widgets")]
fn is_flick_selector(kind: &WidgetKind<'_>) -> bool {
    matches!(
        kind,
        WidgetKind::Roller {
            selection: RollerSelection::Flick,
            ..
        }
    )
}

/// True for the roller a *touch* picks: a design that asked for `RollerSelection::Touch`.
#[cfg(feature = "rich-widgets")]
fn is_touch_roller(kind: &WidgetKind<'_>) -> bool {
    matches!(
        kind,
        WidgetKind::Roller {
            selection: RollerSelection::Touch,
            ..
        }
    )
}

/// The value selectors: a finger step moves the value by one of the widget's own steps.
///
/// `None` means "not a value selector", which is a different answer from `Some(false)` — a value
/// selector that was already standing at its end and had nowhere to go.
#[cfg(feature = "rich-widgets")]
fn drag_step_value(kind: &mut WidgetKind<'_>, direction: i8, wrap: bool) -> Option<bool> {
    match kind {
        WidgetKind::Spinbox {
            value,
            min,
            max,
            step,
            ..
        } => {
            let (lo, hi) = ((*min).min(*max), (*min).max(*max));
            let next = value
                .saturating_add(i32::from(direction) * (*step).max(1))
                .clamp(lo, hi);
            let changed = next != *value;
            *value = next;
            Some(changed)
        }
        WidgetKind::NumberPicker {
            value, min, max, ..
        } => {
            let (lo, hi) = ((*min).min(*max), (*min).max(*max));
            let next = value.saturating_add(i32::from(direction)).clamp(lo, hi);
            let changed = next != *value;
            *value = next;
            Some(changed)
        }
        WidgetKind::TimePicker {
            hour,
            is_12h,
            is_pm,
            ..
        } => {
            let (next_hour, next_pm) = step_time_of_day(*hour, *is_pm, *is_12h, direction, wrap);
            let changed = next_hour != *hour || next_pm != *is_pm;
            *hour = next_hour;
            *is_pm = next_pm;
            Some(changed)
        }
        _ => None,
    }
}

/// One drag step of a time picker's hour, in the widget's own terms.
///
/// `wrap` is the same `menu_contract.wrap_navigation` the list-like selectors obey: off, the hour
/// stops at the end of its range; on, it rolls over. The 12-hour case is why this is a function of
/// its own — the arithmetic has to happen on a 24-hour value and be written back to two fields,
/// because 12 AM + 1 hour is 1 AM while 12 PM + 1 hour is 1 PM, and a bare `hour + 1` would quietly
/// turn one of those into the other.
#[cfg(feature = "rich-widgets")]
fn step_time_of_day(hour: u8, is_pm: bool, is_12h: bool, direction: i8, wrap: bool) -> (u8, bool) {
    let step = |from: i32, span: i32| {
        if wrap {
            (from + i32::from(direction)).rem_euclid(span)
        } else {
            (from + i32::from(direction)).clamp(0, span - 1)
        }
    };
    if !is_12h {
        return (step(i32::from(hour.min(23)), 24) as u8, is_pm);
    }
    let hour12 = i32::from(hour.clamp(1, 12));
    let day_hour = if hour12 == 12 { 0 } else { hour12 } + if is_pm { 12 } else { 0 };
    let next = step(day_hour, 24);
    let back = match next % 12 {
        0 => 12,
        other => other as u8,
    };
    (back, next >= 12)
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn bump_index_with_wrap(current: &mut usize, len: usize, delta: i8, wrap: bool) -> bool {
    if len == 0 {
        return false;
    }
    let next = if delta >= 0 {
        if *current + 1 >= len {
            if wrap {
                0
            } else {
                *current
            }
        } else {
            *current + 1
        }
    } else if *current == 0 {
        if wrap {
            len - 1
        } else {
            *current
        }
    } else {
        *current - 1
    };
    if next != *current {
        *current = next;
        true
    } else {
        false
    }
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn keyboard_char_for_layout(
    keys: &[char],
    alt_keys: Option<&[char]>,
    selected: usize,
    layout: KeyboardLayout,
) -> Option<char> {
    let base = keys.get(selected).copied()?;
    Some(match layout {
        KeyboardLayout::Normal => base,
        KeyboardLayout::Shift => {
            if base.is_ascii_alphabetic() {
                base.to_ascii_uppercase()
            } else {
                base
            }
        }
        KeyboardLayout::Symbols => alt_keys
            .and_then(|keys| keys.get(selected).copied())
            .unwrap_or('#'),
    })
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn textarea_text(buf: &[u8; TEXTAREA_CAPACITY], len: u8) -> &str {
    let used = (len as usize).min(TEXTAREA_CAPACITY);
    core::str::from_utf8(&buf[..used]).unwrap_or("")
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn textarea_storage_from_str(text: &str) -> ([u8; TEXTAREA_CAPACITY], u8) {
    let mut out = [0u8; TEXTAREA_CAPACITY];
    let mut len = 0usize;
    for ch in text.chars() {
        let mut tmp = [0u8; 4];
        let enc = ch.encode_utf8(&mut tmp).as_bytes();
        if len + enc.len() > TEXTAREA_CAPACITY {
            break;
        }
        out[len..len + enc.len()].copy_from_slice(enc);
        len += enc.len();
    }
    (out, len as u8)
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn textarea_storage_from_chars(
    chars: &heapless::Vec<char, TEXTAREA_CAPACITY>,
) -> ([u8; TEXTAREA_CAPACITY], u8) {
    let mut out = [0u8; TEXTAREA_CAPACITY];
    let mut len = 0usize;
    for ch in chars {
        let mut tmp = [0u8; 4];
        let enc = ch.encode_utf8(&mut tmp).as_bytes();
        if len + enc.len() > TEXTAREA_CAPACITY {
            break;
        }
        out[len..len + enc.len()].copy_from_slice(enc);
        len += enc.len();
    }
    (out, len as u8)
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn char_at(text: &str, idx: usize) -> Option<char> {
    text.chars().nth(idx)
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn prev_word_boundary(text: &str, cursor: usize) -> usize {
    let mut pos = cursor.min(text.chars().count());
    while pos > 0 && char_at(text, pos - 1).is_some_and(|ch| ch.is_whitespace()) {
        pos -= 1;
    }
    while pos > 0 && char_at(text, pos - 1).is_some_and(|ch| !ch.is_whitespace()) {
        pos -= 1;
    }
    pos
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn next_word_boundary(text: &str, cursor: usize) -> usize {
    let len = text.chars().count();
    let mut pos = cursor.min(len);
    while pos < len && char_at(text, pos).is_some_and(|ch| !ch.is_whitespace()) {
        pos += 1;
    }
    while pos < len && char_at(text, pos).is_some_and(|ch| ch.is_whitespace()) {
        pos += 1;
    }
    pos
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn delete_selection_if_any(
    chars: &mut heapless::Vec<char, TEXTAREA_CAPACITY>,
    cursor: &mut usize,
    selection: &mut Option<(usize, usize)>,
) -> bool {
    let Some((start, end)) = *selection else {
        return false;
    };
    let start = start.min(end).min(chars.len());
    let end = end.max(start).min(chars.len());
    if end <= start {
        *selection = None;
        *cursor = start;
        return false;
    }
    for _ in start..end {
        chars.remove(start);
    }
    *cursor = start;
    *selection = None;
    true
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn textarea_row_col_at_cursor(
    text: &str,
    cursor: usize,
    wrap_cols: usize,
) -> (usize, usize) {
    let mut row = 0usize;
    let mut col = 0usize;
    for ch in text.chars().take(cursor) {
        if ch == '\n' {
            row += 1;
            col = 0;
            continue;
        }
        col += 1;
        if col >= wrap_cols {
            row += 1;
            col = 0;
        }
    }
    (row, col)
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn textarea_cursor_from_row_col(
    text: &str,
    target_row: usize,
    target_col: usize,
    wrap_cols: usize,
) -> usize {
    let mut row = 0usize;
    let mut col = 0usize;
    let mut idx = 0usize;
    for ch in text.chars() {
        if row == target_row && col >= target_col {
            break;
        }
        if ch == '\n' {
            if row == target_row {
                break;
            }
            row += 1;
            col = 0;
            idx += 1;
            continue;
        }
        idx += 1;
        col += 1;
        if col >= wrap_cols {
            if row == target_row {
                break;
            }
            row += 1;
            col = 0;
        }
    }
    idx
}

#[cfg(feature = "rich-widgets")]
pub(crate) fn textarea_row_end_col(text: &str, target_row: usize, wrap_cols: usize) -> usize {
    let mut row = 0usize;
    let mut col = 0usize;
    for ch in text.chars() {
        if row == target_row {
            if ch == '\n' {
                break;
            }
            col += 1;
            if col >= wrap_cols {
                break;
            }
        } else if ch == '\n' {
            row += 1;
            col = 0;
        } else {
            col += 1;
            if col >= wrap_cols {
                row += 1;
                col = 0;
            }
        }
    }
    col
}

/// A finger on a keypad, through the same events the generated `pointer()` sends.
#[cfg(all(test, feature = "rich-widgets"))]
mod keypad_touch_tests {
    use crate::geometry::Rect;
    use crate::input::{InputEvent, PointerButton, PointerState, UiEvent};
    use crate::style::Style;
    use crate::widget::WidgetId;
    use crate::widgets::{KeypadKey, KeypadMode, KeypadWidget, WidgetKind};
    use crate::GuiContext;

    type Ctx = GuiContext<'static, 32, 64, 16>;

    /// A keypad filling the bottom of a portrait panel, as the designer pins it.
    const RECT: Rect = Rect::new(0, 242, 320, 158);

    fn keypad() -> (Ctx, WidgetId, KeypadWidget) {
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 400));
        let pad = KeypadWidget::new();
        let id = ctx.add_keypad_styled(RECT, pad, Style::panel()).unwrap();
        (ctx, id, pad)
    }

    fn point(ctx: &mut Ctx, x: i32, y: i32, state: PointerState) {
        ctx.handle_input(InputEvent::Pointer {
            x,
            y,
            state,
            button: PointerButton::Primary,
        })
        .unwrap();
    }

    fn key_centre(pad: &KeypadWidget, key: KeypadKey) -> (i32, i32) {
        let index = (0..pad.key_count())
            .find(|index| pad.key_for_index(*index) == Some(key))
            .unwrap_or_else(|| panic!("no {key:?} key in {:?}", pad.mode));
        let cell = pad
            .key_rect_at(RECT, index, crate::font::FontId::Tiny3x5)
            .expect("the key is laid out");
        (cell.x + cell.w as i32 / 2, cell.y + cell.h as i32 / 2)
    }

    fn tap(ctx: &mut Ctx, pad: &KeypadWidget, key: KeypadKey) {
        let (x, y) = key_centre(pad, key);
        point(ctx, x, y, PointerState::Pressed);
        point(ctx, x, y, PointerState::Released);
    }

    /// The keypad as it is *now*: a mode or a Shift changes the layout, so a stale copy would look
    /// for digits among the letters.
    fn current(ctx: &Ctx, id: WidgetId) -> KeypadWidget {
        match ctx
            .widgets()
            .iter()
            .find(|node| node.id == id)
            .map(|node| node.kind)
        {
            Some(WidgetKind::Keypad(pad)) => pad,
            _ => panic!("the keypad is gone"),
        }
    }

    fn text(ctx: &Ctx, id: WidgetId) -> heapless::String<64> {
        let mut out = heapless::String::new();
        let _ = out.push_str(ctx.keypad_text(id).unwrap_or(""));
        out
    }

    #[test]
    fn a_tap_types_its_key_and_enter_hands_the_line_over() {
        let (mut ctx, id, pad) = keypad();
        tap(&mut ctx, &pad, KeypadKey::Char('h'));
        tap(&mut ctx, &pad, KeypadKey::Char('i'));
        assert_eq!(text(&ctx, id).as_str(), "hi");
        while let Some(_) = ctx.pop_event() {}
        // Enter submits: the handler gets the line and the box is empty for the next one.
        tap(&mut ctx, &pad, KeypadKey::Enter);
        assert_eq!(ctx.keypad_submitted(id), Some("hi"));
        assert_eq!(
            ctx.keypad_text(id),
            Some(""),
            "the line is cleared by submitting it"
        );
        let mut entered = false;
        while let Some(event) = ctx.pop_event() {
            if event == UiEvent::Submitted(id) {
                entered = true;
            }
        }
        assert!(
            entered,
            "an Enter raises Submitted, which is what the handler hangs off"
        );
    }

    #[test]
    fn the_mode_key_cycles_and_the_digits_type_where_the_letters_were() {
        let (mut ctx, id, pad) = keypad();
        // The digits are on the letters page now, so the mode key goes straight to the symbols.
        tap(&mut ctx, &pad, KeypadKey::Char('7'));
        assert_eq!(ctx.keypad_text(id), Some("7"));
        tap(&mut ctx, &pad, KeypadKey::Mode);
        assert_eq!(ctx.keypad_mode(id), Some(KeypadMode::Symbol));
        // The layout moved with the mode: a symbol is where a letter used to be, so the keys are
        // read back from the widget rather than from the copy taken before the tap.
        let symbols = current(&ctx, id);
        tap(&mut ctx, &symbols, KeypadKey::Char('~'));
        assert_eq!(ctx.keypad_text(id), Some("7~"));
        tap(&mut ctx, &symbols, KeypadKey::Mode);
        assert_eq!(ctx.keypad_mode(id), Some(KeypadMode::Text));
        let letters = current(&ctx, id);
        tap(&mut ctx, &letters, KeypadKey::Char('a'));
        assert_eq!(ctx.keypad_text(id), Some("7~a"));
    }

    #[test]
    fn shift_is_one_character_and_the_caps_key_is_the_lock() {
        // Asked for 2026-11-02: "Add a 'Caps-Lock' key for locking caps ... SHIFT key tapped once will
        // type out the 1st character as shifted and then revert back to lower case." Through the touch
        // path, because that is what the glass does — the widget's own state is only half of it.
        let (mut ctx, id, pad) = keypad();
        tap(&mut ctx, &pad, KeypadKey::Shift);
        assert_eq!(ctx.keypad_shift(id), Some(true));
        assert_eq!(
            current(&ctx, id).legend(KeypadKey::Char('q')),
            Some('Q'),
            "every letter legend says what it will type"
        );
        tap(&mut ctx, &pad, KeypadKey::Char('q'));
        assert_eq!(
            ctx.keypad_shift(id),
            Some(false),
            "one character spends the single tap"
        );
        assert_eq!(
            current(&ctx, id).legend(KeypadKey::Char('q')),
            Some('q'),
            "and the labels go back with it"
        );
        tap(&mut ctx, &pad, KeypadKey::Char('w'));
        assert_eq!(
            ctx.keypad_text(id),
            Some("Qw"),
            "and the next is lower case"
        );

        // The Caps key is the lock: capitals stay on until it is pressed again.
        tap(&mut ctx, &pad, KeypadKey::CapsLock);
        assert_eq!(ctx.keypad_shift(id), Some(true));
        for ch in ['a', 'b', 'c'] {
            let pad = current(&ctx, id);
            tap(&mut ctx, &pad, KeypadKey::Char(ch));
        }
        assert_eq!(
            ctx.keypad_text(id),
            Some("QwABC"),
            "a lock outlives the letters"
        );
        assert_eq!(ctx.keypad_shift(id), Some(true), "and is still on");
        tap(&mut ctx, &pad, KeypadKey::CapsLock);
        assert_eq!(
            ctx.keypad_shift(id),
            Some(false),
            "one more press turns it off"
        );
        tap(&mut ctx, &pad, KeypadKey::Char('e'));
        assert_eq!(ctx.keypad_text(id), Some("QwABCe"));

        // A double tap of SHIFT is two toggles now, not a lock.
        tap(&mut ctx, &pad, KeypadKey::Shift);
        tap(&mut ctx, &pad, KeypadKey::Shift);
        assert_eq!(
            ctx.keypad_shift(id),
            Some(false),
            "the second tap takes the capital back"
        );
    }

    /// Spending a Shift turns every letter key back to lower case, so the whole face has to be
    /// repainted -- a key-and-entry repaint would leave the other letters wearing the old capitals.
    #[test]
    fn spending_a_shift_repaints_every_legend() {
        let (mut ctx, _id, pad) = keypad();
        let mut buffer = crate::test_buffer::TestBuffer::new(320, 400);
        ctx.render(&mut buffer).unwrap();
        ctx.clear_dirty();
        while let Some(_) = ctx.pop_event() {}
        tap(&mut ctx, &pad, KeypadKey::Shift);
        ctx.clear_dirty();
        tap(&mut ctx, &pad, KeypadKey::Char('k'));
        let face = RECT.w * RECT.h;
        let damaged: u32 = ctx
            .dirty_regions()
            .iter()
            .map(|region| region.w * region.h)
            .sum();
        assert!(
            damaged * 2 >= face,
            "the spent Shift changes every legend, so the face is repainted: {damaged} of {face}"
        );
    }

    #[test]
    fn backspace_deletes_one_item_and_clear_empties_the_line() {
        let (mut ctx, id, pad) = keypad();
        for ch in ['a', 'b', 'c'] {
            tap(&mut ctx, &pad, KeypadKey::Char(ch));
        }
        tap(&mut ctx, &pad, KeypadKey::Backspace);
        assert_eq!(ctx.keypad_text(id), Some("ab"));
        tap(&mut ctx, &pad, KeypadKey::Clear);
        assert_eq!(ctx.keypad_text(id), Some(""));
    }

    /// The two cursor keys reach the line through the touch path, and the next key overwrites the
    /// character under the cursor (asked for 2026-10-21).
    #[test]
    fn the_cursor_keys_move_and_the_next_key_overwrites() {
        let (mut ctx, id, pad) = keypad();
        for ch in ['a', 'b', 'c'] {
            tap(&mut ctx, &pad, KeypadKey::Char(ch));
        }
        tap(&mut ctx, &pad, KeypadKey::Left);
        tap(&mut ctx, &pad, KeypadKey::Left);
        tap(&mut ctx, &pad, KeypadKey::Char('q'));
        assert_eq!(
            ctx.keypad_text(id),
            Some("aqc"),
            "the key replaces the character under the cursor"
        );
        tap(&mut ctx, &pad, KeypadKey::Right);
        tap(&mut ctx, &pad, KeypadKey::Char('w'));
        assert_eq!(
            ctx.keypad_text(id),
            Some("aqcw"),
            "past the last character the next key appends again"
        );
    }

    #[test]
    fn a_finger_that_slides_off_the_key_types_nothing() {
        let (mut ctx, id, pad) = keypad();
        let (x, y) = key_centre(&pad, KeypadKey::Char('q'));
        point(&mut ctx, x, y, PointerState::Pressed);
        // Off the key and out of the widget entirely, then up.
        point(&mut ctx, x, RECT.y - 40, PointerState::Moved);
        point(&mut ctx, x, RECT.y - 40, PointerState::Released);
        assert_eq!(
            ctx.keypad_text(id),
            Some(""),
            "sliding off a key cancels it"
        );
        // And sliding *onto* another key presses that one, like a phone keypad.
        point(&mut ctx, x, y, PointerState::Pressed);
        let (nx, ny) = key_centre(&pad, KeypadKey::Char('w'));
        point(&mut ctx, nx, ny, PointerState::Moved);
        point(&mut ctx, nx, ny, PointerState::Released);
        assert_eq!(ctx.keypad_text(id), Some("w"));
    }

    #[test]
    fn a_key_damages_itself_and_the_entry_box_not_the_whole_face() {
        let (mut ctx, id, pad) = keypad();
        // One frame first, so the whole panel is not the damage.
        let mut buffer = crate::test_buffer::TestBuffer::new(320, 400);
        ctx.render(&mut buffer).unwrap();
        ctx.clear_dirty();
        while let Some(_) = ctx.pop_event() {}
        tap(&mut ctx, &pad, KeypadKey::Char('k'));
        let damaged = ctx.dirty_regions();
        assert!(!damaged.is_empty(), "a tap repaints something");
        let face = RECT.w * RECT.h;
        for region in damaged {
            let area = region.w * region.h;
            assert!(
                area * 2 < face,
                "a key tap must not repaint the whole face: {region:?} of {RECT:?}"
            );
        }
        assert_eq!(ctx.keypad_text(id), Some("k"));
    }
}

/// A finger on a slider's grip (reported 2026-10-17).
///
/// The grip could be seen on the panel but not dragged: a press focused it and drew it pressed,
/// and the value only ever moved from the arrow keys, so a finger on the glass did nothing. These
/// drive the same events the generated `pointer()` sends, and hold the geometry to the promise the
/// renderer makes -- the pixel a finger presses is the pixel the grip is drawn at.
#[cfg(all(test, feature = "rich-widgets"))]
mod slider_touch_tests {
    use crate::geometry::Rect;
    use crate::input::{InputEvent, PointerButton, PointerState};
    use crate::style::Style;
    use crate::widget::WidgetId;
    use crate::widgets::slider_value_at_x;
    use crate::GuiContext;

    type Ctx = GuiContext<'static, 32, 64, 16>;

    /// A slider from 0 to 100 across the panel, a ten-pixel grip, and a label beside it to press
    /// by mistake.
    fn slider() -> (Ctx, WidgetId) {
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let id = ctx
            .add_slider_sized(
                Rect::new(20, 40, 200, 24),
                0.0,
                0.0,
                100.0,
                10,
                Style::panel(),
            )
            .unwrap();
        (ctx, id)
    }

    fn point(ctx: &mut Ctx, x: i32, y: i32, state: PointerState) {
        ctx.handle_input(InputEvent::Pointer {
            x,
            y,
            state,
            button: PointerButton::Primary,
        })
        .unwrap();
    }

    /// The track's inner rect for `Style::panel()`: two pixels of padding and one of border on
    /// every side. Spelled out rather than imported so a change to either shows up here.
    const INNER_X: i32 = 23;
    const INNER_W: u32 = 194;
    /// The grip is ten pixels wide, so it travels `INNER_W - 10` and is centred on the finger.
    const TRAVEL: i32 = INNER_W as i32 - 10;

    fn value_of(ctx: &Ctx, id: WidgetId) -> f32 {
        ctx.slider_value(id).expect("the slider is still a slider")
    }

    #[test]
    fn a_press_puts_the_grip_under_the_finger() {
        let (mut ctx, id) = slider();
        // The grip is centred on the finger, so the middle of the *range* is half the travel plus
        // half a grip: pressing at half the travel would ask for a little under fifty, which is
        // what a grip whose left edge followed the finger would do.
        let middle = INNER_X + TRAVEL / 2 + 5;
        point(&mut ctx, middle, 52, PointerState::Pressed);
        assert!(
            (value_of(&ctx, id) - 50.0).abs() < 0.5,
            "a press in the middle asked for 50, got {}",
            value_of(&ctx, id)
        );
        // And the same x is what the renderer's geometry says the finger meant.
        let expected = slider_value_at_x(
            Rect::new(20, 40, 200, 24),
            Style::panel(),
            0.0,
            100.0,
            10,
            middle,
        );
        assert_eq!(value_of(&ctx, id), expected);
    }

    #[test]
    fn a_drag_carries_the_grip_and_says_so() {
        let (mut ctx, id) = slider();
        point(&mut ctx, INNER_X, 52, PointerState::Pressed);
        ctx.clear_dirty();
        while let Some(_) = ctx.pop_event() {}
        let mut x = INNER_X;
        let mut seen = 0usize;
        for _ in 0..8 {
            x += 20;
            point(&mut ctx, x, 52, PointerState::Moved);
            if ctx.pop_event().is_some() {
                seen += 1;
            }
        }
        // 160 pixels of travel out of 184 is most of the range, not none of it.
        assert!(
            value_of(&ctx, id) > 80.0,
            "a drag to the right should raise the value, got {}",
            value_of(&ctx, id)
        );
        assert!(
            seen >= 7,
            "each move that changed the value reported it, saw {seen}"
        );
        // A move repaints the slider, not the panel.
        let damaged = ctx.dirty_regions();
        assert_eq!(damaged.len(), 1, "one damaged region");
        assert!(
            damaged[0].w <= 200 && damaged[0].h <= 24,
            "and it is the slider's own cell: {:?}",
            damaged[0]
        );
    }

    #[test]
    fn a_release_keeps_the_value_and_going_past_the_end_clamps() {
        let (mut ctx, id) = slider();
        point(&mut ctx, INNER_X + 40, 52, PointerState::Pressed);
        let held = value_of(&ctx, id);
        point(&mut ctx, INNER_X + 40, 52, PointerState::Released);
        assert_eq!(value_of(&ctx, id), held, "a release must not undo the drag");
        // A finger that wanders off the widget still has the grip: the press captured it, and the
        // ends are the ends rather than a value outside the range.
        point(&mut ctx, INNER_X, 52, PointerState::Pressed);
        point(&mut ctx, -500, 52, PointerState::Moved);
        assert_eq!(value_of(&ctx, id), 0.0);
        point(&mut ctx, 5000, 52, PointerState::Moved);
        assert_eq!(value_of(&ctx, id), 100.0);
    }

    #[test]
    fn a_press_elsewhere_leaves_the_slider_alone() {
        let (mut ctx, id) = slider();
        let before = value_of(&ctx, id);
        point(&mut ctx, 300, 200, PointerState::Pressed);
        point(&mut ctx, 250, 200, PointerState::Moved);
        point(&mut ctx, 250, 200, PointerState::Released);
        assert_eq!(
            value_of(&ctx, id),
            before,
            "a press on the panel is not a press on the slider"
        );
    }
}

/// A finger on a weather widget's day buttons, through the same events the generated `pointer()`
/// sends.
///
/// The widget draws a Day 0/Day 1 bar along its bottom when the design places one; these drive
/// the same events a touch on the panel sends, and hold the hit to the promise the renderer makes --
/// the bar a finger presses is the bar it saw, and a drag across the bar changes nothing.
#[cfg(all(test, feature = "rich-widgets"))]
mod weather_day_button_tests {
    use crate::font::FontId;
    use crate::geometry::Rect;
    use crate::input::{InputEvent, PointerButton, PointerState};
    use crate::style::Style;
    use crate::widget::WidgetId;
    use crate::widgets::{WeatherDay, WeatherForecast, YrWeatherWidget, WidgetKind};
    use crate::GuiContext;
    use embedded_graphics_core::pixelcolor::{Rgb565, RgbColor};

    type Ctx = GuiContext<'static, 32, 64, 16>;

    /// A weather widget in the panel's style, the bar placed, and a forecast with a distinguishable
    /// reading per day.
    fn weather() -> (Ctx, WidgetId) {
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let mut widget = YrWeatherWidget::new();
        widget.forecast = WeatherForecast {
            today: crate::widgets::DayForecast {
                valid: true,
                air_temperature_c: 21.5,
                ..crate::widgets::DayForecast::empty()
            },
            tomorrow: crate::widgets::DayForecast {
                valid: true,
                air_temperature_c: 12.0,
                ..crate::widgets::DayForecast::empty()
            },
            fetched: true,
        };
        widget.day_buttons = true;
        // The bar wears an ink of its own, so a test can tell a button's outline from the white
        // one a touch paints on it -- and from the panel's white text.
        widget.button_color = Some(Rgb565::new(0, 63, 0));
        let id = ctx.add_yr_weather_styled(Rect::new(0, 0, 100, 60), widget, Style::panel()).unwrap();
        (ctx, id)
    }

    fn shown(ctx: &Ctx, id: WidgetId) -> WeatherDay {
        match ctx
            .widgets()
            .iter()
            .find(|node| node.id == id)
            .map(|node| node.kind)
        {
            Some(WidgetKind::YrWeather(widget)) => widget.shown_day(),
            _ => panic!("the widget is gone"),
        }
    }

    fn point(ctx: &mut Ctx, x: i32, y: i32, state: PointerState) {
        ctx.handle_input(InputEvent::Pointer {
            x,
            y,
            state,
            button: PointerButton::Primary,
        })
        .unwrap();
    }

    /// The bar for `Style::panel()` at `Rect::new(0, 0, 100, 60)`: the style's one-pixel border and
    /// two-pixel padding inset the inner rect to x 3..97, y 3..57, and the widget's own Tiny3x5
    /// font gives the bar a line height of 6, so it is 6 + 2 * 2 = 10 tall and sits at y 47..57 --
    /// its halves centred on x 25 and x 75.
    fn tap(ctx: &mut Ctx, x: i32) {
        point(ctx, x, 52, PointerState::Pressed);
        point(ctx, x, 52, PointerState::Released);
    }

    #[test]
    fn a_tap_on_each_half_of_the_bar_shows_that_day() {
        let (mut ctx, id) = weather();
        assert_eq!(shown(&ctx, id), WeatherDay::Today, "today comes first");
        tap(&mut ctx, 75);
        assert_eq!(shown(&ctx, id), WeatherDay::Tomorrow, "the right half shows tomorrow");
        tap(&mut ctx, 25);
        assert_eq!(shown(&ctx, id), WeatherDay::Today, "and the left half shows today again");
    }

    /// A touch on a day button is the button's, not the widget's: the widget's own border keeps the
    /// design's colour and the button under the finger answers with a white outline, which goes
    /// when the finger lifts.
    ///
    /// The widget's border used to brighten to white instead -- the focused and pressed faces both
    /// do (`Style::with_highlighted_outline`) and the focus stayed on the widget afterwards, so one
    /// tap left the whole card outlined white until something else was touched (reported
    /// 2027-01-01). The panel's white numerals are why the bar wears a green ink in these tests.
    #[test]
    fn a_touch_on_a_day_button_marks_only_that_button() {
        use crate::test_buffer::TestBuffer;

        // The widget's own border, and the two buttons' outlines: the bar sits at y 47..57 inside
        // the panel, Day 0 across x 3..50 and Day 1 across x 50..97, so one pixel on each button's
        // left column is enough to tell all three apart.
        fn border(ctx: &mut Ctx) -> Option<Rgb565> {
            let mut buffer = TestBuffer::new(320, 240);
            ctx.render(&mut buffer).unwrap();
            buffer.pixel_at(0, 30)
        }
        fn day0(ctx: &mut Ctx) -> Option<Rgb565> {
            let mut buffer = TestBuffer::new(320, 240);
            ctx.render(&mut buffer).unwrap();
            buffer.pixel_at(3, 52)
        }
        fn day1(ctx: &mut Ctx) -> Option<Rgb565> {
            let mut buffer = TestBuffer::new(320, 240);
            ctx.render(&mut buffer).unwrap();
            buffer.pixel_at(50, 52)
        }

        let ink = Rgb565::new(0, 63, 0);
        let (mut ctx, id) = weather();
        assert_eq!(
            border(&mut ctx),
            Some(Style::panel().border.color),
            "the panel's own border is what the widget wears to begin with"
        );
        // Day 0 is the default selection, so it wears red; Day 1 keeps the button's ink.
        assert_eq!(day0(&mut ctx), Some(Rgb565::RED), "Day 0 starts red");
        assert_eq!(day1(&mut ctx), Some(ink), "and Day 1 wears its own ink");

        // A finger on the Day 1 half: only that button's outline turns white, and the widget is
        // neither focused nor pressed.
        point(&mut ctx, 75, 52, PointerState::Pressed);
        assert_eq!(ctx.focus(), None, "the bar's buttons take no focus");
        assert_eq!(
            border(&mut ctx),
            Some(Style::panel().border.color),
            "a finger on the bar leaves the widget's own border alone"
        );
        assert_eq!(day1(&mut ctx), Some(Rgb565::WHITE), "the touched button turns white");
        assert_eq!(day0(&mut ctx), Some(Rgb565::RED), "and the selected Day 0 stays red");

        // Lifting the finger there shows that day, and the red moves with the selection.
        point(&mut ctx, 75, 52, PointerState::Released);
        assert_eq!(shown(&ctx, id), WeatherDay::Tomorrow, "the tap showed the other day");
        assert_eq!(day1(&mut ctx), Some(Rgb565::RED), "Day 1 turns red when selected");
        assert_eq!(day0(&mut ctx), Some(ink), "and Day 0 goes back to the button's ink");
        assert_eq!(border(&mut ctx), Some(Style::panel().border.color));

        // A finger that slides onto the other button marks that one instead, and a drag still
        // changes no day.
        point(&mut ctx, 75, 52, PointerState::Pressed);
        point(&mut ctx, 25, 52, PointerState::Moved);
        assert_eq!(day0(&mut ctx), Some(Rgb565::WHITE), "the mark follows the finger");
        assert_eq!(day1(&mut ctx), Some(Rgb565::RED), "and leaves the selected button red");
        point(&mut ctx, 25, 52, PointerState::Released);
        assert_eq!(shown(&ctx, id), WeatherDay::Tomorrow, "a flick across the bar is no tap");
        assert_eq!(day0(&mut ctx), Some(ink), "and the mark is cleared on the release");
    }

    #[test]
    fn a_touch_above_the_bar_leaves_the_day_alone() {
        let (mut ctx, id) = weather();
        point(&mut ctx, 75, 20, PointerState::Pressed);
        point(&mut ctx, 75, 20, PointerState::Released);
        assert_eq!(shown(&ctx, id), WeatherDay::Today, "only the bar is a button");
    }

    #[test]
    fn a_drag_across_the_bar_changes_nothing() {
        let (mut ctx, id) = weather();
        point(&mut ctx, 25, 52, PointerState::Pressed);
        point(&mut ctx, 75, 52, PointerState::Moved);
        point(&mut ctx, 75, 52, PointerState::Released);
        assert_eq!(shown(&ctx, id), WeatherDay::Today, "a flick past the bar is not a tap");
    }

    #[test]
    fn a_widget_without_the_bar_placed_has_no_buttons() {
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let id = ctx
            .add_yr_weather(Rect::new(0, 0, 100, 60), Style::panel())
            .unwrap();
        point(&mut ctx, 75, 52, PointerState::Pressed);
        point(&mut ctx, 75, 52, PointerState::Released);
        assert_eq!(shown(&ctx, id), WeatherDay::Today, "nothing to tap without the bar");
    }

    #[test]
    fn the_hit_matches_the_rect_the_button_is_drawn_in() {
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let mut widget = YrWeatherWidget::new();
        widget.day_buttons = true;
        let id = ctx.add_yr_weather_styled(Rect::new(0, 0, 100, 60), widget, Style::panel()).unwrap();
        let held = match ctx
            .widgets()
            .iter()
            .find(|node| node.id == id)
            .map(|node| node.kind)
        {
            Some(WidgetKind::YrWeather(widget)) => widget,
            _ => panic!("the widget is gone"),
        };
        // Whatever padding and border the style resolves to, the widget's own hit answers from the
        // very rects the renderer draws the buttons in.
        let style = ctx
            .widgets()
            .iter()
            .find(|node| node.id == id)
            .map(|node| node.style.resolve(crate::style::VisualState::Normal))
            .expect("the node is there");
        let inner = crate::Block::styled(style).inner(Rect::new(0, 0, 100, 60));
        let font = FontId::Tiny3x5;
        // The bar's last row is the inner rect's bottom edge: a point one pixel inside its left
        // edge lies in the bar's left half, whatever padding and border the style resolves to.
        assert!(
            held.day_button_at(inner, font, inner.x + 1, inner.y + inner.h as i32 - 1).is_some(),
            "the bar reaches the bottom of the widget's cell"
        );
    }
}

/// The finger as a way to turn a selector (`GuiContext::drag_step_selection`).
///
/// A drag is driven the way the firmware drives it: `Pointer` events with `PointerState::Moved`
/// between a press and a release — exactly what the generated `ui.rs` `pointer()` sends while a
/// finger is down on the panel, and what no test had ever sent to a selector before.
#[cfg(all(test, feature = "rich-widgets"))]
mod drag_tests {
    use super::{
        is_drag_selector, is_flick_selector, is_touch_roller, step_time_of_day,
        MAX_DRAG_STEPS_PER_SAMPLE, MIN_DRAG_STEP_PX,
    };
    use crate::geometry::Rect;
    use crate::input::{InputEvent, PointerButton, PointerState, UiEvent};
    use crate::widget::{MenuContract, WidgetId};
    use crate::widgets::{RollerSelection, WidgetKind};
    use crate::GuiContext;
    use crate::Style;

    /// The roller the designer drops by default.
    const SIZE: u32 = 80;
    /// One drawn row of it: `rect.h / ROLLER_ROWS`, which is one item of drag.
    const ROW: i32 = SIZE as i32 / 3;
    const ITEMS: &[&str] = &["one", "two", "three", "four"];

    /// The context under test, with room for the events a press and a drag raise: the default
    /// `<32, 16, 16>` fills up during one press and the next call answers `EventsFull`.
    type Ctx = GuiContext<'static, 32, 64, 16>;

    fn roller(size: (u32, u32)) -> (Ctx, WidgetId) {
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let id = ctx
            .add_roller(
                Rect::new(100, 100, size.0, size.1),
                ITEMS,
                0,
                Style::panel(),
            )
            .unwrap();
        (ctx, id)
    }

    fn point(ctx: &mut Ctx, x: i32, y: i32, state: PointerState) {
        ctx.handle_input(InputEvent::Pointer {
            x,
            y,
            state,
            button: PointerButton::Primary,
        })
        .unwrap();
    }

    /// Press at `at`, then move by each offset in turn.
    fn drag(ctx: &mut Ctx, at: (i32, i32), moves: &[i32]) {
        point(ctx, at.0, at.1, PointerState::Pressed);
        let mut y = at.1;
        for dy in moves {
            y += dy;
            point(ctx, at.0, y, PointerState::Moved);
        }
    }

    /// A press and a release at the same point, with nothing in between: a touch.
    fn tap(ctx: &mut Ctx, x: i32, y: i32) {
        point(ctx, x, y, PointerState::Pressed);
        point(ctx, x, y, PointerState::Released);
    }

    /// The same roller, but picked by a touch on one of its bars rather than by a flick.
    fn touch_roller(size: (u32, u32)) -> (Ctx, WidgetId) {
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let id = ctx
            .add_roller_with_selection(
                Rect::new(100, 100, size.0, size.1),
                ITEMS,
                0,
                RollerSelection::Touch,
                Style::panel(),
            )
            .unwrap();
        (ctx, id)
    }

    /// The index any index-keeping widget shows.
    fn index_of(ctx: &Ctx, id: WidgetId) -> Option<usize> {
        let node = ctx.widgets().iter().find(|n| n.id == id)?;
        Some(match node.kind {
            WidgetKind::Roller { selected, .. }
            | WidgetKind::Menu { selected, .. }
            | WidgetKind::RichMenu { selected, .. }
            | WidgetKind::Dropdown { selected, .. }
            | WidgetKind::List { selected, .. }
            | WidgetKind::CircularList { selected, .. }
            | WidgetKind::Carousel { selected, .. }
            | WidgetKind::FeedTimeline { selected, .. }
            | WidgetKind::Keyboard { selected, .. } => selected,
            _ => return None,
        })
    }

    /// The value a numeric control shows.
    fn value_of(ctx: &Ctx, id: WidgetId) -> Option<i32> {
        let node = ctx.widgets().iter().find(|n| n.id == id)?;
        match node.kind {
            WidgetKind::Spinbox { value, .. } | WidgetKind::NumberPicker { value, .. } => {
                Some(value)
            }
            _ => None,
        }
    }

    /// Whether a checkbox is checked.
    fn checked_of(ctx: &Ctx, id: WidgetId) -> Option<bool> {
        let node = ctx.widgets().iter().find(|n| n.id == id)?;
        match node.kind {
            WidgetKind::Checkbox { checked, .. } => Some(checked),
            _ => None,
        }
    }

    /// A time picker's hour and period.
    fn time_of(ctx: &Ctx, id: WidgetId) -> Option<(u8, bool)> {
        let node = ctx.widgets().iter().find(|n| n.id == id)?;
        match node.kind {
            WidgetKind::TimePicker { hour, is_pm, .. } => Some((hour, is_pm)),
            _ => None,
        }
    }

    fn is_value_changed(ctx: &Ctx, id: WidgetId) -> bool {
        ctx.events
            .iter()
            .any(|e| matches!(e, UiEvent::ValueChanged(w) if *w == id))
    }

    #[test]
    fn a_flick_turns_the_roller_one_item_however_far_the_finger_travels() {
        // Asked 2026-10-15: *"Change the drag behaviour to a 'top-down' flick and a bottom-up flick. The
        // top-down flick must roll the roller 1 step down. The bottom-up flick must roll the roller 1 step
        // up."* So the *gesture* is the unit, not the distance — five rows of slide is still one item, and
        // another item costs another flick.
        let (mut ctx, id) = roller((SIZE, SIZE));
        drag(&mut ctx, (140, 140), &[ROW]);
        assert_eq!(
            index_of(&ctx, id),
            Some(1),
            "one drawn row of travel is one flick, one item down"
        );
        assert!(
            is_value_changed(&ctx, id),
            "and the design is told, like the arrow keys tell it"
        );
        drag(&mut ctx, (140, 140), &[ROW * 5]);
        assert_eq!(
            index_of(&ctx, id),
            Some(2),
            "a long flick is one item, not five"
        );
        drag(&mut ctx, (140, 140), &[-ROW]);
        assert_eq!(index_of(&ctx, id), Some(1), "a flick up steps back one");
    }

    #[test]
    fn a_spent_flick_does_not_turn_again_when_the_finger_slides_on() {
        // The rest of the gesture is spent, in both directions: sliding further down does not earn a second
        // item, and sliding back up does not undo the one it already turned. A second turn is a second flick.
        let (mut ctx, id) = roller((SIZE, SIZE));
        drag(&mut ctx, (140, 140), &[ROW, ROW, ROW]);
        assert_eq!(
            index_of(&ctx, id),
            Some(1),
            "three rows of slide in one gesture is still one turn"
        );
        let (mut ctx, id) = roller((SIZE, SIZE));
        drag(&mut ctx, (140, 140), &[ROW, -ROW * 3]);
        assert_eq!(
            index_of(&ctx, id),
            Some(1),
            "and sliding back up does not take it away again"
        );
    }

    #[test]
    fn half_a_row_waits_and_the_remainder_is_carried() {
        let (mut ctx, id) = roller((SIZE, SIZE));
        drag(&mut ctx, (140, 140), &[ROW / 2]);
        assert_eq!(
            index_of(&ctx, id),
            Some(0),
            "half a row is not a whole flick"
        );
        // The other half finishes the row, because the movement is accumulated rather than rounded: the panel
        // samples the finger far more often than a flick takes, so a flick arrives as several small moves.
        point(&mut ctx, 140, 140 + ROW, PointerState::Moved);
        assert_eq!(
            index_of(&ctx, id),
            Some(1),
            "the two halves add up to one flick"
        );
    }

    #[test]
    fn a_touch_on_the_top_bar_takes_the_item_above_and_the_bottom_bar_the_one_below() {
        // Asked 2026-10-15: *"A touch on one of the three visible bars, selects the touched bar."* The bars
        // are drawn by `widgets::roller_row`, so the offsets below aim at the outer two of them.
        let (mut ctx, id) = touch_roller((SIZE, SIZE));
        tap(&mut ctx, 140, 140 + ROW);
        assert_eq!(
            index_of(&ctx, id),
            Some(1),
            "the bottom bar takes the item below the middle one"
        );
        assert!(
            is_value_changed(&ctx, id),
            "and the design is told, like the arrow keys tell it"
        );

        let (mut ctx, id) = touch_roller((SIZE, SIZE));
        tap(&mut ctx, 140, 140 - ROW);
        assert_eq!(
            index_of(&ctx, id),
            Some(3),
            "the top bar takes the item above, wrapping round from the first"
        );
    }

    #[test]
    fn a_touch_on_the_middle_bar_changes_nothing() {
        // It is the selected item already, and the selection the design reports must not churn.
        let (mut ctx, id) = touch_roller((SIZE, SIZE));
        tap(&mut ctx, 140, 140);
        assert_eq!(index_of(&ctx, id), Some(0), "the middle bar is a no-op");
        assert!(
            !is_value_changed(&ctx, id),
            "and nothing is reported as having changed"
        );
    }

    #[test]
    fn a_slide_that_started_on_a_bar_is_not_a_touch() {
        // A press that ends somewhere else is a drag, not a touch: without that, every scroll gesture across
        // the roller would also select the bar it started on.
        let (mut ctx, id) = touch_roller((SIZE, SIZE));
        point(&mut ctx, 140, 140 + ROW, PointerState::Pressed);
        point(
            &mut ctx,
            140,
            140 + ROW + MIN_DRAG_STEP_PX,
            PointerState::Moved,
        );
        point(&mut ctx, 140, 140 + ROW, PointerState::Released);
        assert_eq!(
            index_of(&ctx, id),
            Some(0),
            "the finger moved, so no bar was selected"
        );
    }

    #[test]
    fn a_touch_roller_lets_the_view_behind_it_have_the_slide() {
        // A touch roller has no gesture of its own, so a drag across it belongs to the page it is on -- the
        // answer when the choice was made: *"Let the enclosing view have it."*
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let view = ctx
            .add_scroll_view(Rect::new(0, 0, 200, 200), 0, 800, Style::panel())
            .unwrap();
        let roll = ctx
            .add_roller_with_selection(
                Rect::new(20, 20, SIZE, SIZE),
                ITEMS,
                0,
                RollerSelection::Touch,
                Style::panel(),
            )
            .unwrap();
        ctx.add_child(view, roll).unwrap();

        drag(&mut ctx, (60, 60), &[-40]);
        assert!(
            ctx.scroll_offset(view).unwrap_or(0) > 0,
            "the view scrolled, where a flick roller would have kept the movement"
        );
        assert_eq!(index_of(&ctx, roll), Some(0), "and the roller did not turn");
    }

    #[test]
    fn a_short_roller_uses_the_floor_rather_than_a_third_of_its_height() {
        // 18 px tall is the sim fixture's roller; a third of it is 6 px, which would fire on every
        // sample the panel sends.
        let (mut ctx, id) = roller((150, 18));
        drag(&mut ctx, (175, 109), &[MIN_DRAG_STEP_PX]);
        assert_eq!(
            index_of(&ctx, id),
            Some(1),
            "one flick costs the floor, not 6 px"
        );
        drag(&mut ctx, (175, 109), &[MIN_DRAG_STEP_PX - 1]);
        assert_eq!(
            index_of(&ctx, id),
            Some(1),
            "and just under it does not turn it"
        );
    }

    #[test]
    fn a_jump_is_capped_so_a_slow_frame_cannot_skip_the_list() {
        // The cap belongs to the selectors that spend the travel row by row. The roller is turned by a flick,
        // so for it a long gap between two samples is not a jump at all — see the flick tests above.
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let menu = ctx
            .add_menu(Rect::new(0, 0, 120, 120), ITEMS, 0, Style::panel())
            .unwrap();
        let step = 120 / 3;
        drag(
            &mut ctx,
            (60, 60),
            &[step * (MAX_DRAG_STEPS_PER_SAMPLE + 4)],
        );
        assert_eq!(
            index_of(&ctx, menu),
            Some(MAX_DRAG_STEPS_PER_SAMPLE as usize % ITEMS.len()),
            "one sample moves at most the cap, however far the finger travelled"
        );
    }

    #[test]
    fn the_roller_is_the_one_selector_a_flick_turns_rather_than_a_drag() {
        // The two rules, side by side on the same travel: asked for as "the Roller only", so that a long list
        // still follows the finger instead of costing a flick per item.
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let roll = ctx
            .add_roller(Rect::new(0, 0, SIZE, SIZE), ITEMS, 0, Style::panel())
            .unwrap();
        let menu = ctx
            .add_menu(Rect::new(140, 0, 120, 120), ITEMS, 0, Style::panel())
            .unwrap();

        drag(&mut ctx, (40, 40), &[ROW * 2]);
        drag(&mut ctx, (200, 60), &[(120 / 3) * 2]);
        assert_eq!(index_of(&ctx, roll), Some(1), "the roller turned once");
        assert_eq!(
            index_of(&ctx, menu),
            Some(2),
            "and the same travel turned the menu twice"
        );
    }

    #[test]
    fn the_drag_obeys_the_wrap_setting_the_arrow_keys_use() {
        let (mut ctx, id) = roller((SIZE, SIZE));
        drag(&mut ctx, (140, 140), &[-ROW]);
        assert_eq!(
            index_of(&ctx, id),
            Some(3),
            "wrapping on: back from the first item is the last"
        );
        drag(&mut ctx, (140, 140), &[ROW]);
        assert_eq!(
            index_of(&ctx, id),
            Some(0),
            "and forward from the last is the first"
        );
        ctx.set_menu_contract(MenuContract {
            wrap_navigation: false,
            ..Default::default()
        });
        drag(&mut ctx, (140, 140), &[-ROW]);
        assert_eq!(
            index_of(&ctx, id),
            Some(0),
            "wrapping off: it stops at the first item, as the keys do"
        );
    }

    #[test]
    fn a_selector_inside_a_scroll_view_takes_the_drag_and_the_view_stays_put() {
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let view = ctx
            .add_scroll_view(Rect::new(0, 0, 200, 200), 0, 800, Style::panel())
            .unwrap();
        let roll = ctx
            .add_roller(Rect::new(20, 20, SIZE, SIZE), ITEMS, 0, Style::panel())
            .unwrap();
        ctx.add_child(view, roll).unwrap();

        drag(&mut ctx, (60, 60), &[ROW]);
        assert_eq!(
            index_of(&ctx, roll),
            Some(1),
            "the finger was on the roller, so the roller turns"
        );
        assert_eq!(
            ctx.scroll_offset(view),
            Some(0),
            "and the view behind it does not also scroll"
        );

        // A flick that has not covered its row yet still belongs to the roller: without that, the first half
        // of every flick would scroll the page instead of turning the wheel.
        drag(&mut ctx, (60, 60), &[ROW / 2]);
        assert_eq!(
            index_of(&ctx, roll),
            Some(1),
            "half a row is not a flick, so nothing turns"
        );
        assert_eq!(
            ctx.scroll_offset(view),
            Some(0),
            "but the roller keeps the movement all the same"
        );
    }

    #[test]
    fn a_drag_on_the_view_itself_still_scrolls_it() {
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let view = ctx
            .add_scroll_view(Rect::new(0, 0, 200, 200), 0, 800, Style::panel())
            .unwrap();
        drag(&mut ctx, (100, 100), &[-40]);
        assert!(
            ctx.scroll_offset(view).unwrap_or(0) > 0,
            "an empty part of the view is still a scroll gesture"
        );
    }

    #[test]
    fn the_other_index_selectors_turn_with_the_same_finger() {
        // One rule for keys and finger: these are the kinds `adjust_focused_selection` steps, and
        // the drag calls it, so each is asserted through the event it raises rather than through a
        // getter per widget.
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let list = ctx
            .add_list(Rect::new(0, 0, 120, 120), ITEMS, 0, 4, Style::panel())
            .unwrap();
        let menu = ctx
            .add_menu(Rect::new(140, 0, 120, 120), ITEMS, 0, Style::panel())
            .unwrap();
        let carousel = ctx
            .add_carousel(
                Rect::new(0, 140, 120, 80),
                ITEMS,
                0,
                crate::widgets::CarouselSpec::new(16, 4),
                Style::panel(),
            )
            .unwrap();

        // Each widget costs its own drawn row, so each is dragged by its own step: a list divides its
        // height by `visible_rows`, and a menu and a carousel by their three rows. The dropdown is
        // the one that needs a word of its own — see the two tests below.
        for (id, at, step) in [
            (list, (60, 60), 120 / 4),
            (menu, (200, 60), 120 / 3),
            (carousel, (60, 180), 80 / 3),
        ] {
            ctx.events.clear();
            drag(&mut ctx, at, &[step]);
            assert_eq!(
                ctx.focus(),
                Some(id),
                "the press lands on and focuses the widget under it"
            );
            assert_eq!(
                index_of(&ctx, id),
                Some(1),
                "a drag turns it, like the keys do"
            );
            assert!(is_value_changed(&ctx, id), "and raises ValueChanged");
        }
    }

    #[test]
    fn an_open_dropdown_turns_by_drag_when_a_press_does_not_toggle_it() {
        // The drag reaches a dropdown when the app has taken the toggle contract off and opens it
        // itself; the next test pins why that is the only way it can work.
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        ctx.set_menu_contract(MenuContract {
            select_opens_dropdown: false,
            ..Default::default()
        });
        let drop = ctx
            .add_dropdown(Rect::new(140, 140, 120, 20), ITEMS, 0, Style::panel())
            .unwrap();
        ctx.set_dropdown_open(drop, true).unwrap();

        drag(&mut ctx, (200, 150), &[MIN_DRAG_STEP_PX]);
        assert_eq!(
            index_of(&ctx, drop),
            Some(1),
            "the open list turns under the finger"
        );
        assert!(is_value_changed(&ctx, drop));
    }

    #[test]
    fn with_the_default_contract_a_press_closes_a_dropdown_instead_of_stepping_it() {
        // `select_opens_dropdown` means a press *toggles* the list — so the press that would start a
        // drag is also the one that dismisses it. That is the contract's own behaviour and not
        // something the drag may quietly override, so it is pinned here rather than worked around.
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let drop = ctx
            .add_dropdown(Rect::new(140, 140, 120, 20), ITEMS, 0, Style::panel())
            .unwrap();
        ctx.set_dropdown_open(drop, true).unwrap();

        drag(&mut ctx, (200, 150), &[MIN_DRAG_STEP_PX]);
        assert_eq!(
            index_of(&ctx, drop),
            Some(0),
            "the press closed the list instead of stepping it"
        );
    }

    #[test]
    fn a_drag_steps_a_spinbox_number_picker_and_time_picker_by_their_own_step() {
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let spin = ctx
            .add_spinbox(Rect::new(0, 0, 80, 24), 0, 100, 50, Style::panel())
            .unwrap();
        let pick = ctx
            .add_number_picker(Rect::new(0, 40, 80, 24), 0, 10, 5, " kg", Style::panel())
            .unwrap();
        let time = ctx
            .add_time_picker(Rect::new(0, 80, 80, 24), 11, 30, true, true, Style::panel())
            .unwrap();

        drag(&mut ctx, (40, 12), &[MIN_DRAG_STEP_PX]);
        drag(&mut ctx, (40, 52), &[-MIN_DRAG_STEP_PX]);
        drag(&mut ctx, (40, 92), &[-MIN_DRAG_STEP_PX]);

        assert!(
            value_of(&ctx, spin).unwrap() > 50,
            "the spinbox moved by its own step"
        );
        assert_eq!(
            value_of(&ctx, pick),
            Some(4),
            "the number picker moved by exactly one"
        );
        assert_eq!(
            time_of(&ctx, time),
            Some((10, true)),
            "11 PM back an hour is 10 PM: the period follows the hour it was on"
        );
    }

    #[test]
    fn a_value_control_stops_at_its_bounds() {
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let pick = ctx
            .add_number_picker(Rect::new(0, 0, 80, 24), 0, 3, 3, "", Style::panel())
            .unwrap();
        drag(&mut ctx, (40, 12), &[MIN_DRAG_STEP_PX, MIN_DRAG_STEP_PX]);
        assert_eq!(
            value_of(&ctx, pick),
            Some(3),
            "a value selector has no wrapping to obey"
        );
    }

    #[test]
    fn a_twelve_hour_picker_rolls_the_period_with_the_hour() {
        // 11 PM + 1 is 12 AM, and 11 AM + 1 is 12 PM: a bare `hour + 1` turns one of those into the
        // other, which is why the pair is computed from a 24-hour value.
        assert_eq!(step_time_of_day(11, true, true, 1, true), (12, false));
        assert_eq!(step_time_of_day(11, false, true, 1, true), (12, true));
        assert_eq!(
            step_time_of_day(12, false, true, -1, true),
            (11, true),
            "12 AM back one hour is 11 PM"
        );
        assert_eq!(
            step_time_of_day(12, true, true, 1, true),
            (1, true),
            "12 PM forward is 1 PM"
        );
    }

    #[test]
    fn a_twenty_four_hour_picker_clamps_or_wraps_by_the_same_setting() {
        assert_eq!(
            step_time_of_day(23, false, false, 1, false),
            (23, false),
            "wrapping off stops at 23:00"
        );
        assert_eq!(
            step_time_of_day(23, false, false, 1, true),
            (0, false),
            "wrapping on rolls into 00:00"
        );
        assert_eq!(step_time_of_day(0, false, false, -1, false), (0, false));
        assert_eq!(step_time_of_day(0, false, false, -1, true), (23, false));
    }

    #[test]
    fn an_action_that_changed_the_widget_gives_the_focus_back() {
        // Asked 2026-10-14: *"When the widgits action was performed (e.g. a checkbox sate was toggled), that
        // widgit should automatically lose focus."*
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let check = ctx
            .add_checkbox(Rect::new(0, 0, 120, 24), "Enable", false, Style::panel())
            .unwrap();

        point(&mut ctx, 60, 12, PointerState::Pressed);
        // This engine activates on the *press*, so the focus is taken and handed straight back inside that
        // one event: the widget never stays highlighted, which is the whole point of the report.
        assert_eq!(
            ctx.focus(),
            None,
            "the widget acted, so it did not keep the focus"
        );
        assert!(
            ctx.events
                .iter()
                .any(|e| matches!(e, UiEvent::Focused(id) if *id == check)),
            "it did take the focus on the way in"
        );
        assert!(
            ctx.events
                .iter()
                .any(|e| matches!(e, UiEvent::Defocused(id) if *id == check)),
            "and gave it back again"
        );
        point(&mut ctx, 60, 12, PointerState::Released);

        assert_eq!(checked_of(&ctx, check), Some(true), "the tap toggled it");
        assert_eq!(ctx.focus(), None, "and nothing is left focused afterwards");
    }

    #[test]
    fn a_tap_that_changed_nothing_keeps_the_focus() {
        // The roller is the other half of the same report: a tap selects nothing (a drag does), so it keeps
        // the focus -- which no longer recolours anything, so nothing is hidden by it either.
        let (mut ctx, id) = roller((SIZE, SIZE));
        point(&mut ctx, 140, 140, PointerState::Pressed);
        point(&mut ctx, 140, 140, PointerState::Released);
        assert_eq!(
            ctx.focus(),
            Some(id),
            "nothing changed, so nothing is given up"
        );
    }

    #[test]
    fn a_drag_that_turns_a_selector_keeps_the_focus_it_needs() {
        // The drag needs the widget focused to know which one to turn (see `drag_step_selection`), so the
        // auto-defocus must not fire on a movement that changed the selection -- only on an activation.
        let (mut ctx, id) = roller((SIZE, SIZE));
        drag(&mut ctx, (140, 140), &[ROW]);
        assert_eq!(index_of(&ctx, id), Some(1));
        assert_eq!(ctx.focus(), Some(id), "a turned roller still has the focus");
    }

    #[test]
    fn the_drag_set_is_the_key_step_set_and_never_the_view() {
        // The roller is deliberately *not* in the drag set any more: it is turned by a flick or by a touch on
        // one of its bars, never by how far the finger slid (`is_flick_selector`, `is_touch_roller`).
        for selection in [RollerSelection::Flick, RollerSelection::Touch] {
            assert!(
                !is_drag_selector(&WidgetKind::Roller {
                    items: ITEMS,
                    selected: 0,
                    selection
                }),
                "a roller is turned by its own gesture, not by a drag"
            );
        }
        assert!(is_flick_selector(&WidgetKind::Roller {
            items: ITEMS,
            selected: 0,
            selection: RollerSelection::Flick
        }));
        assert!(
            !is_flick_selector(&WidgetKind::Roller {
                items: ITEMS,
                selected: 0,
                selection: RollerSelection::Touch
            }),
            "a touch roller is not turned by a flick"
        );
        assert!(is_touch_roller(&WidgetKind::Roller {
            items: ITEMS,
            selected: 0,
            selection: RollerSelection::Touch
        }));
        assert!(
            !is_touch_roller(&WidgetKind::Roller {
                items: ITEMS,
                selected: 0,
                selection: RollerSelection::Flick
            }),
            "and a flick roller is not picked by a touch"
        );
        assert!(is_drag_selector(&WidgetKind::List {
            items: ITEMS,
            selected: 0,
            offset: 0,
            visible_rows: 4
        }));
        assert!(
            !is_drag_selector(&WidgetKind::ScrollView {
                offset_y: 0,
                content_h: 400
            }),
            "the view scrolls itself; that is what the drag defers to"
        );
        // A press on an autocomplete confirms the selection and collapses the list — and does not
        // focus the widget — so a finger can never find it expanded and focused. Its own test above
        // pins the dropdown's version of the same contract problem.
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let auto = ctx
            .add_autocomplete_widget(Rect::new(0, 0, 160, 60), ITEMS, Style::panel())
            .unwrap();
        let kind = ctx
            .widgets()
            .iter()
            .find(|n| n.id == auto)
            .map(|n| n.kind)
            .unwrap();
        assert!(
            !is_drag_selector(&kind),
            "an autocomplete cannot be reached by a finger"
        );
        // A value control is stepped as a value, not as an index. Built through the builder so the
        // test does not have to restate the widget's own defaults to name the kind.
        let mut ctx: Ctx = GuiContext::new(Rect::new(0, 0, 320, 240));
        let spin = ctx
            .add_spinbox(Rect::new(0, 0, 80, 24), 0, 9, 0, Style::panel())
            .unwrap();
        let kind = ctx
            .widgets()
            .iter()
            .find(|n| n.id == spin)
            .map(|n| n.kind)
            .unwrap();
        assert!(
            !is_drag_selector(&kind),
            "a value control is stepped as a value, not as an index"
        );
    }
}
