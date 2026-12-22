using System.ComponentModel.DataAnnotations;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Dtos;

/// <summary>Cuerpo de un comentario nuevo. Autor y fecha los pone el servidor.</summary>
public sealed record CommentRequest
{
    // Se recorta al asignar, así los límites se miden sobre el texto recortado.
    [Required, StringLength(2000, MinimumLength = 1)]
    public string Body { get; init => field = value?.Trim() ?? ""; } = "";

    public bool IsInternal { get; init; }
}

/// <summary>Un mensaje de la conversación. Del autor, solo nombre y rol: sin email.</summary>
public sealed record CommentItem(
    int Id,
    string Body,
    bool IsInternal,
    int AuthorId,
    string AuthorName,
    Role AuthorRole,
    DateTimeOffset CreatedAt);

/// <summary>El comentario guardado, o el motivo por el que no se guardó.</summary>
public sealed record CommentResult(CommentItem? Comment, TicketResult? Error = null);
