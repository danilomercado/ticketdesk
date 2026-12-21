using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using TicketDesk.Api.Entities;

namespace TicketDesk.Api.Data.Configurations;

public class AffectedSystemConfiguration : IEntityTypeConfiguration<AffectedSystem>
{
    public void Configure(EntityTypeBuilder<AffectedSystem> builder)
    {
        builder.Property(s => s.Code).HasMaxLength(6).IsRequired();
        builder.Property(s => s.Name).HasMaxLength(80).IsRequired();
        builder.HasIndex(s => s.Code).IsUnique();
    }
}
